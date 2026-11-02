import { marked } from 'marked';
import DOMPurify from 'dompurify';

// LLM 输出不可信：先解析 markdown，再经 DOMPurify 净化后才允许插入 DOM
marked.setOptions({
  breaks: true,
  gfm: true
});

const PURIFY_CONFIG = {
  ALLOWED_TAGS: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'span', 'div', 'br', 'hr',
    'strong', 'b', 'em', 'i', 'del', 's',
    'ul', 'ol', 'li',
    'blockquote', 'pre', 'code',
    'a', 'img',
    'table', 'thead', 'tbody', 'tr', 'th', 'td'
  ],
  ALLOWED_ATTR: ['href', 'title', 'src', 'alt', 'target', 'rel'],
  FORBID_TAGS: ['script', 'style', 'iframe', 'form', 'object', 'embed'],
  FORBID_ATTR: ['onerror', 'onclick', 'onload', 'onmouseover', 'style']
};

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  // 外链统一新窗口打开并断开 opener，防止反向钓鱼
  if (node.tagName === 'A' && node.getAttribute('href')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer nofollow');
  }
});

/**
 * 渲染 AI 文本为净化后的 HTML 字符串。
 */
export function renderMarkdown(text = '') {
  if (!text) {
    return '';
  }
  const html = marked.parse(String(text));
  return DOMPurify.sanitize(html, PURIFY_CONFIG);
}
