#!/usr/bin/env python3
"""CityAIHub 自研并发压测器。

场景：
  prepare-tokens  批量准备登录 token（发码 -> redis 读码 -> 登录），落盘 JSON
  seckill         token 池并发抢同一张秒杀券（栅栏对齐，真正同时发出）
  rate-limit      单用户并发打限流接口，验证滑动窗口放行数精确等于阈值
  login           验证码+登录全链路吞吐
  shop            /shop/of/type（DB 分页）vs /shop/{id}（缓存命中）延迟对比
  verify-seckill  压测后的 DB/Redis 断言（订单数、去重、库存、关单回补）

用法示例：
  python bench.py prepare-tokens --start 13800010000 --count 1000 --out tokens.json
  python bench.py seckill --voucher-id 100 --tokens tokens.json
  python bench.py rate-limit --token <T> --total 80 --expect-allow 60
  python bench.py verify-seckill --voucher-id 100 --expect-success 100 --phase pre-close
  python bench.py verify-seckill --voucher-id 100 --expect-success 100 --phase post-close

依赖：python 3.9+、aiohttp（pip install aiohttp）；读验证码依赖宿主机 redis-cli。
输出：tools/bench/results/<场景>-<时间戳>.json
"""
import argparse
import asyncio
import json
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

import aiohttp

BASE = "http://localhost:8083"
RESULTS_DIR = Path(__file__).parent / "results"
REDIS_CONTAINER = "cityai-mysql"  # 仅 mysql 在 docker；redis 是宿主机服务
MYSQL_CONTAINER = "cityai-mysql"
MYSQL_DB = "hm-dianping"


def now_ms() -> int:
    return int(time.perf_counter() * 1000)


def percentile(sorted_latencies, p):
    if not sorted_latencies:
        return 0
    idx = max(int(len(sorted_latencies) * p / 100 + 0.999) - 1, 0)
    return sorted_latencies[idx]


class Metrics:
    def __init__(self):
        self.latencies = []
        self.outcomes = {}
        self.per_outcome_latencies = {}
        self.t0 = 0.0
        self.t1 = 0.0

    def record(self, outcome, latency_ms):
        self.latencies.append(latency_ms)
        self.outcomes[outcome] = self.outcomes.get(outcome, 0) + 1
        self.per_outcome_latencies.setdefault(outcome, []).append(latency_ms)

    def summary(self, started_at, ended_at):
        lat = sorted(self.latencies)
        span = max(ended_at - started_at, 0.001)
        def dist(values):
            v = sorted(values)
            return {"p50_ms": percentile(v, 50), "p95_ms": percentile(v, 95),
                    "min_ms": v[0] if v else 0, "max_ms": v[-1] if v else 0}
        return {
            "total": len(lat),
            "rps": round(len(lat) / span, 1),
            "p50_ms": percentile(lat, 50),
            "p95_ms": percentile(lat, 95),
            "p99_ms": percentile(lat, 99),
            "min_ms": lat[0] if lat else 0,
            "max_ms": lat[-1] if lat else 0,
            "outcomes": dict(sorted(self.outcomes.items(), key=lambda kv: -kv[1])),
            "per_outcome": {k: {"count": len(v), **dist(v)} for k, v in
                            sorted(self.per_outcome_latencies.items())},
        }


def save_result(name, payload):
    RESULTS_DIR.mkdir(exist_ok=True)
    path = RESULTS_DIR / f"{name}-{datetime.now().strftime('%Y%m%d-%H%M%S')}.json"
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[result] {path}")


def redis_get(key):
    return subprocess.run(["redis-cli", "GET", key], capture_output=True, text=True).stdout.strip()


def redis_batch(keys):
    if not keys:
        return {}
    out = subprocess.run(["redis-cli", "MGET", *keys], capture_output=True, text=True).stdout.splitlines()
    return dict(zip(keys, [v.strip() for v in out]))


def docker_mysql(sql):
    r = subprocess.run(
        ["docker", "exec", MYSQL_CONTAINER, "mysql", "-uroot", "-p123456", MYSQL_DB, "-e", sql, "-N"],
        capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"mysql query failed: {r.stderr.strip()[:300]}")
    return [line.strip() for line in r.stdout.strip().splitlines() if line.strip()]


async def send_json(session, method, url, token=None, json_body=None, timeout=60):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["authorization"] = token
    t0 = time.perf_counter()
    try:
        async with session.request(method, url, headers=headers, json=json_body,
                                   timeout=aiohttp.ClientTimeout(total=timeout)) as resp:
            body = await resp.json(content_type=None)
            return resp.status, body, (time.perf_counter() - t0) * 1000
    except Exception as e:
        return -1, {"error": repr(e)}, (time.perf_counter() - t0) * 1000


# ---------------------------------------------------------------- prepare-tokens
async def cmd_prepare_tokens(args):
    phones = [str(args.start + i) for i in range(args.count)]
    tokens = {}
    conn = aiohttp.TCPConnector(limit=args.concurrency)
    async with aiohttp.ClientSession(connector=conn) as session:
        waves = [phones[i:i + args.wave] for i in range(0, len(phones), args.wave)]
        for wi, wave in enumerate(waves):
            results = await asyncio.gather(*[send_json(session, "POST", f"{BASE}/user/code?phone={p}") for p in wave])
            bad = sum(1 for s, b, _ in results if not (s == 200 and b.get("success")))
            if bad:
                print(f"[warn] wave {wi}: {bad} 发码失败")
            codes = redis_batch([f"login:code:{p}" for p in wave])
            login_results = await asyncio.gather(*[
                send_json(session, "POST", f"{BASE}/user/login", json_body={"phone": p, "code": codes.get(f"login:code:{p}", "")})
                for p in wave])
            for p, (s, b, _) in zip(wave, login_results):
                if s == 200 and b.get("success") and b.get("data"):
                    tokens[p] = b["data"]
            print(f"[prepare] wave {wi + 1}/{len(waves)}: 累计 {len(tokens)}/{args.count} tokens")

    missing = args.count - len(tokens)
    print(f"[prepare] 完成：{len(tokens)} tokens，缺失 {missing}")
    save_result("tokens", {"start_phone": args.start, "count": args.count, "tokens": tokens})
    return 0 if missing == 0 else 1


# ---------------------------------------------------------------- seckill
async def cmd_seckill(args):
    tokens = list(json.loads(Path(args.tokens).read_text(encoding="utf-8"))["tokens"].values())
    if args.count and args.count < len(tokens):
        tokens = tokens[:args.count]
    url = f"{BASE}/voucher-order/seckill/{args.voucher_id}"
    metrics = Metrics()
    started_at = time.perf_counter()
    start_event = asyncio.Event()

    async def one(token):
        await start_event.wait()
        s, b, lat = await send_json(session, "POST", url, token=token, timeout=60)
        if s == 200 and b.get("success"):
            outcome = "success"
        elif b.get("errorMsg") == "库存不足":
            outcome = "out_of_stock"
        elif b.get("errorMsg") == "不能重复下单":
            outcome = "duplicate"
        elif b.get("errorMsg") and "频繁" in b.get("errorMsg"):
            outcome = "rate_limited"
        else:
            outcome = f"other:{(b.get('errorMsg') or 'http' + str(s))[:24]}"
        metrics.record(outcome, lat)
        return b

    conn = aiohttp.TCPConnector(limit=0, force_close=False)
    async with aiohttp.ClientSession(connector=conn) as session:
        tasks = [asyncio.create_task(one(t)) for t in tokens]
        await asyncio.sleep(0.5)  # 让全部任务就位到栅栏
        start_event.set()
        bodies = await asyncio.gather(*tasks)

    ended_at = time.perf_counter()
    success_orders = [b.get("data") for b in bodies if isinstance(b, dict) and b.get("success")]
    summary = metrics.summary(started_at, ended_at)
    payload = {"voucher_id": args.voucher_id, "users": len(tokens), **summary,
               "success_order_ids": success_orders}
    save_result("seckill", payload)
    print(json.dumps({k: v for k, v in payload.items() if k != "success_order_ids"},
                     ensure_ascii=False, indent=1))
    return 0


# ---------------------------------------------------------------- rate-limit
async def cmd_rate_limit(args):
    metrics = Metrics()
    started_at = time.perf_counter()
    conn = aiohttp.TCPConnector(limit=0)
    async with aiohttp.ClientSession(connector=conn) as session:
        async def one():
            s, b, lat = await send_json(session, "GET", f"{BASE}{args.url}", token=args.token)
            allowed = s == 200 and isinstance(b, dict) and "capacity" in b
            metrics.record("allowed" if allowed else "limited_or_error", lat)
            return allowed

        results = await asyncio.gather(*[one() for _ in range(args.total)])
    ended_at = time.perf_counter()
    allowed = sum(1 for r in results if r)
    summary = metrics.summary(started_at, ended_at)
    verdict = "PASS" if allowed == args.expect_allow else "FAIL"
    payload = {"url": args.url, "total": args.total, "expect_allow": args.expect_allow,
               "allowed": allowed, "verdict": verdict, **summary}
    save_result("rate-limit", payload)
    print(json.dumps(payload, ensure_ascii=False, indent=1))
    return 0 if verdict == "PASS" else 1


# ---------------------------------------------------------------- login
async def cmd_login(args):
    phones = [str(args.start + i) for i in range(args.count)]
    metrics = Metrics()
    started_at = time.perf_counter()
    sem = asyncio.Semaphore(args.concurrency)
    conn = aiohttp.TCPConnector(limit=args.concurrency)
    async with aiohttp.ClientSession(connector=conn) as session:
        async def one(phone):
            async with sem:
                s1, b1, lat1 = await send_json(session, "POST", f"{BASE}/user/code?phone={phone}")
                code = redis_get(f"login:code:{phone}")
                s2, b2, lat2 = await send_json(session, "POST", f"{BASE}/user/login",
                                               json_body={"phone": phone, "code": code})
                ok = s1 == 200 and b1.get("success") and s2 == 200 and b2.get("success")
                metrics.record("login_ok" if ok else "login_fail", lat1 + lat2)

        await asyncio.gather(*[one(p) for p in phones])
    ended_at = time.perf_counter()
    payload = {"count": args.count, "concurrency": args.concurrency, **metrics.summary(started_at, ended_at)}
    save_result("login", payload)
    print(json.dumps(payload, ensure_ascii=False, indent=1))
    return 0


# ---------------------------------------------------------------- shop
async def cmd_shop(args):
    metrics = Metrics()
    started_at = time.perf_counter()
    sem = asyncio.Semaphore(args.concurrency)
    conn = aiohttp.TCPConnector(limit=args.concurrency)
    async with aiohttp.ClientSession(connector=conn) as session:
        # 预热缓存
        await send_json(session, "GET", f"{BASE}/shop/{args.shop_id}")

        async def one_db():
            async with sem:
                s, b, lat = await send_json(session, "GET", f"{BASE}/shop/of/type?typeId=1&pageNo=1")
                metrics.record("db_list_ok" if s == 200 and b.get("success") else "db_list_fail", lat)

        async def one_cache():
            async with sem:
                s, b, lat = await send_json(session, "GET", f"{BASE}/shop/{args.shop_id}")
                metrics.record("cache_detail_ok" if s == 200 and b.get("success") else "cache_detail_fail", lat)

        half = args.count // 2
        await asyncio.gather(*[one_db() for _ in range(half)] + [one_cache() for _ in range(half)])
    ended_at = time.perf_counter()
    payload = {"count": args.count, **metrics.summary(started_at, ended_at)}
    save_result("shop", payload)
    print(json.dumps(payload, ensure_ascii=False, indent=1))
    return 0


# ---------------------------------------------------------------- bloom
async def cmd_bloom(args):
    """布隆过滤器行为级验证：并发请求不存在的店铺 id。
    全部应被快速拒绝；若布隆误放行，queryWithPassThrough 会为该 id 写空值缓存
    （cache:shop:<id>），据此精确统计实际误判数与误判率。另验证真实店铺不受影响。"""
    fake_ids = [args.id_base + i for i in range(args.count)]
    # 清理历史空值缓存，保证统计干净（可重复执行）
    leftover = subprocess.run(["redis-cli", "--scan", "--pattern", f"cache:shop:{args.id_base}*"],
                              capture_output=True, text=True).stdout.split()
    if leftover:
        subprocess.run(["redis-cli", "DEL", *leftover], capture_output=True, text=True)
    metrics = Metrics()
    started_at = time.perf_counter()
    conn = aiohttp.TCPConnector(limit=args.concurrency)
    async with aiohttp.ClientSession(connector=conn) as session:
        async def one(fid):
            s, b, lat = await send_json(session, "GET", f"{BASE}/shop/{fid}")
            ok = s == 200 and isinstance(b, dict) and b.get("success") is False                  and "店铺不存在" in str(b.get("errorMsg"))
            metrics.record("rejected" if ok else "unexpected", lat)
        await asyncio.gather(*[one(fid) for fid in fake_ids])
        # 真实店铺不受影响（无误杀）
        s, b, lat = await send_json(session, "GET", f"{BASE}/shop/{args.real_shop_id}")
        real_ok = s == 200 and isinstance(b, dict) and b.get("success") is True
        metrics.record("real_shop_ok" if real_ok else "real_shop_fail", lat)
    ended_at = time.perf_counter()
    # 误放行证据：被布隆放过的不存在 id 会走 DB 并写空值缓存
    fp_keys = subprocess.run(["redis-cli", "--scan", "--pattern", f"cache:shop:{args.id_base}*"],
                             capture_output=True, text=True).stdout.split()
    false_positives = len(fp_keys)
    fpp = round(false_positives / args.count, 5)
    summary = metrics.summary(started_at, ended_at)
    payload = {"fake_ids": args.count, "id_base": args.id_base,
               "bloom_config": "tryInit(100000, 0.01)",
               "false_positives": false_positives, "empirical_fpp": fpp,
               "real_shop_ok": real_ok, **summary}
    save_result("bloom", payload)
    print(json.dumps(payload, ensure_ascii=False, indent=1))
    return 0 if (false_positives <= args.max_fp and real_ok) else 1

# ---------------------------------------------------------------- verify-seckill
def cmd_verify_seckill(args):
    vid = args.voucher_id
    ok = True

    def check(name, actual, expect):
        nonlocal ok
        passed = actual == expect
        ok = ok and passed
        print(f"  [{'PASS' if passed else 'FAIL'}] {name}: 实际={actual} 期望={expect}")

    if args.phase == "pre-close":
        total = docker_mysql(f"SELECT COUNT(*) FROM tb_voucher_order WHERE voucher_id={vid}")[0]
        check("DB 订单行数", int(total), args.expect_success)
        distinct = docker_mysql(f"SELECT COUNT(DISTINCT user_id) FROM tb_voucher_order WHERE voucher_id={vid}")[0]
        check("DB 下单用户去重数", int(distinct), args.expect_success)
        stock = docker_mysql(f"SELECT stock FROM tb_seckill_voucher WHERE voucher_id={vid}")[0]
        check("DB 库存扣到 0", int(stock), 0)
        redis_stock = redis_get(f"seckill:stock:{vid}")
        check("Redis 预扣库存为 0", int(redis_stock or "-1"), 0)
    else:
        stock = docker_mysql(f"SELECT stock FROM tb_seckill_voucher WHERE voucher_id={vid}")[0]
        check("DB 库存关单后回补", int(stock), args.expect_success)
        cancelled = docker_mysql(
            f"SELECT COUNT(*) FROM tb_voucher_order WHERE voucher_id={vid} AND status=4")[0]
        check("订单全部进入已关闭(status=4)", int(cancelled), args.expect_success)
        scard = subprocess.run(["redis-cli", "SCARD", f"seckill:order:{vid}"],
                               capture_output=True, text=True).stdout.strip()
        check("Redis 一人一单集合清空", int(scard or "-1"), 0)
        redis_stock = redis_get(f"seckill:stock:{vid}")
        check("Redis 库存回补", int(redis_stock or "-1"), args.expect_success)

    print(f"verify-seckill[{args.phase}]: {'ALL PASS' if ok else 'HAS FAILURES'}")
    return 0 if ok else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("prepare-tokens")
    p.add_argument("--start", type=int, default=13800010000)
    p.add_argument("--count", type=int, default=1000)
    p.add_argument("--wave", type=int, default=50)
    p.add_argument("--concurrency", type=int, default=25)
    p.add_argument("--out", default="tokens.json")
    p.set_defaults(func=cmd_prepare_tokens)

    p = sub.add_parser("seckill")
    p.add_argument("--voucher-id", type=int, required=True)
    p.add_argument("--tokens", default="tokens.json")
    p.add_argument("--count", type=int, default=0, help="0=用全部 token")
    p.set_defaults(func=cmd_seckill)

    p = sub.add_parser("rate-limit")
    p.add_argument("--token", required=True)
    p.add_argument("--url", default="/ai/agent/stats")
    p.add_argument("--total", type=int, default=80)
    p.add_argument("--expect-allow", type=int, default=60)
    p.set_defaults(func=cmd_rate_limit)

    p = sub.add_parser("login")
    p.add_argument("--start", type=int, default=13800020000)
    p.add_argument("--count", type=int, default=500)
    p.add_argument("--concurrency", type=int, default=100)
    p.set_defaults(func=cmd_login)

    p = sub.add_parser("shop")
    p.add_argument("--shop-id", type=int, default=1)
    p.add_argument("--count", type=int, default=200)
    p.add_argument("--concurrency", type=int, default=50)
    p.set_defaults(func=cmd_shop)

    p = sub.add_parser("bloom")
    p.add_argument("--id-base", type=int, default=999900000)
    p.add_argument("--count", type=int, default=1000)
    p.add_argument("--concurrency", type=int, default=100)
    p.add_argument("--real-shop-id", type=int, default=1)
    p.add_argument("--max-fp", type=int, default=30, help="误判数上限（配置 fpp=1%% 时 1000 个预期约 10 个）")
    p.set_defaults(func=cmd_bloom)

    p = sub.add_parser("verify-seckill")
    p.add_argument("--voucher-id", type=int, required=True)
    p.add_argument("--expect-success", type=int, required=True)
    p.add_argument("--phase", choices=["pre-close", "post-close"], default="pre-close")
    p.set_defaults(func=cmd_verify_seckill)

    args = parser.parse_args()
    import inspect
    result = asyncio.run(args.func(args)) if inspect.iscoroutinefunction(args.func) else args.func(args)
    sys.exit(result or 0)


if __name__ == "__main__":
    main()
