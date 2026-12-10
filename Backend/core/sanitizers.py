from __future__ import annotations

import re

_SCRIPT_BLOCK_RE = re.compile(r'<script\b[^>]*>.*?</script>', re.IGNORECASE | re.DOTALL)
_DANGEROUS_TAGS_RE = re.compile(
    r'</?(?:script|iframe|object|embed|svg|img|style|link|meta|form|input|body|html)\b[^>]*>',
    re.IGNORECASE,
)
_JS_URI_RE = re.compile(r'javascript\s*:', re.IGNORECASE)


def sanitize_plain_text(value: str | None) -> str:
    """Strip executable script/HTML tag blocks and javascript: URIs while keeping normal text intact."""
    if value is None:
        return ''
    text = str(value)
    text = _SCRIPT_BLOCK_RE.sub('', text)
    text = _DANGEROUS_TAGS_RE.sub('', text)
    text = _JS_URI_RE.sub('', text)
    return text.strip()
