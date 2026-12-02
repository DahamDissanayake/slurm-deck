"""The one email layout every kind is rendered into: a table-based card with
inline CSS only (no external CSS, fonts or images), 600 px wide at most.
Every argument is already HTML-escaped by the caller."""

from __future__ import annotations

INK = "#0E131A"
ACCENT = "#8B9CFF"
FONT = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"


def _paragraph(html: str) -> str:
    return (f'<p style="margin:0 0 16px 0;font:16px/1.55 {FONT};color:#1F2733">{html}</p>')


def _button(label: str, url: str) -> str:
    return ('<table role="presentation" cellpadding="0" cellspacing="0" border="0" '
            'style="margin:8px 0 20px 0"><tr>'
            f'<td align="center" bgcolor="{ACCENT}" '
            f'style="background-color:{ACCENT};border-radius:6px">'
            f'<a href="{url}" style="display:inline-block;padding:12px 24px;font:600 16px/1 {FONT};'
            f'color:{INK};text-decoration:none">{label}</a></td></tr></table>')


def _secondary(links: list[tuple[str, str]]) -> str:
    rows = "".join(
        '<tr><td style="border-top:1px solid #E3E7EE;padding:12px 0">'
        f'<a href="{url}" style="font:15px/1.4 {FONT};color:#3B4BD0;text-decoration:none">'
        f'{label}</a></td></tr>' for label, url in links)
    return ('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
            f'style="margin-top:8px">{rows}</table>')


def wrap(*, cluster: str, heading: str, paragraphs: list[str],
         primary: tuple[str, str] | None, secondary: list[tuple[str, str]],
         contact: str | None) -> str:
    """The full HTML page. contact is the escaped contact email, or None."""
    body = (f'<h1 style="margin:0 0 16px 0;font:600 22px/1.3 {FONT};color:{INK}">{heading}</h1>')
    body += "".join(_paragraph(p) for p in paragraphs)
    if primary:
        body += _button(*primary)
    if secondary:
        body += _secondary(secondary)
    footer = (f'<p style="margin:0;font:13px/1.5 {FONT};color:#667085">{cluster}</p>')
    if contact:
        footer += (f'<p style="margin:4px 0 0 0;font:13px/1.5 {FONT};color:#667085">'
                   f'Questions? Contact <a href="mailto:{contact}" '
                   f'style="color:#3B4BD0">{contact}</a></p>')
    return (
        '<!doctype html><html><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1"></head>'
        f'<body style="margin:0;padding:0;background-color:#F2F4F8">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
        'bgcolor="#F2F4F8"><tr><td align="center" style="padding:24px 12px">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
        'style="max-width:600px;background-color:#FFFFFF;border-radius:8px;overflow:hidden">'
        f'<tr><td bgcolor="{INK}" style="background-color:{INK};padding:18px 28px;'
        f"font:600 18px/1 'SFMono-Regular',Menlo,Consolas,monospace;color:{ACCENT}\">"
        f'&gt;_ {cluster}</td></tr>'
        f'<tr><td style="padding:28px">{body}</td></tr>'
        '<tr><td style="padding:16px 28px 24px 28px;border-top:1px solid #E3E7EE">'
        f"{footer}</td></tr>"
        '</table></td></tr></table></body></html>')
