package com.hmdp.service;

import com.hmdp.dto.Result;
import com.hmdp.entity.VoucherOrder;
import com.baomidou.mybatisplus.extension.service.IService;

/**
 * <p>
 *  服务类
 * </p>
 * @since 2021-12-22
 */
public interface IVoucherOrderService extends IService<VoucherOrder> {

    Result buyVoucher(Long voucherId);

    Result seckillVoucher(Long voucherId);

    /**
     * 查询订单状态（校验归属，防止横向越权）
     * @param orderId 订单id
     * @return 订单信息（id/voucherId/status/payTime 等）
     */
    Result queryOrder(Long orderId);

    void createVoucherOrder(VoucherOrder voucherOrder);

    void closeTimeoutOrder(Long orderId);
}