"""Every mail kind goes through the shared layout: card, escaped values, contact line."""

import re
from datetime import UTC, datetime

import pytest

# Importing these registers their kinds, as the web and worker processes do.
import sdweb.jobs.service  # noqa: F401
import sdweb.worker.disk_task  # noqa: F401
import sdweb.worker.expiry_task  # noqa: F401
import sdweb.worker.notify_task  # noqa: F401
from sdweb.config import load_settings
from sdweb.mail import templates

SETTINGS = load_settings({"SD_DATABASE_URL": "postgresql://db/sd", "SD_CLUSTER_NAME": "IIT GPU",
                          "SD_CLUSTER_TZ": "Asia/Colombo", "SD_PUBLIC_HOSTNAME": "deck.x.org"})
LINK = "https://deck.x.org/set-password#token=abc&x=1"
APP = {"full_name": "Ann", "email": "a@x.org", "role_title": "Dr", "organisation": "IIT",
       "contact_number": "077", "reason": "r"}
NOW = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
CONTEXT = {"link": LINK, "until": NOW, "application": APP, "note": "n", "name": "train",
           "job_id": "42", "hours": 2, "new_limit": "10:00:00", "username": "kasun",
           "created_by": "dinuka", "percent": 91, "free": "1 TB", "total": "10 TB", "when": "x",
           "minutes_left": 20, "wanted": 2}


def _all_kinds():
    return sorted(templates._REGISTRY)


def test_the_registry_is_not_empty_and_includes_the_test_mail():
    assert {"set_password", "disk_alert", "test", "job_extended"} <= set(_all_kinds())


@pytest.mark.parametrize("kind", _all_kinds())
def test_every_kind_renders_through_the_layout(kind):
    subject, html, text = templates.render(kind, CONTEXT, SETTINGS)
    assert "max-width:600px" in html and "#0E131A" in html and "#8B9CFF" in html
    assert "&gt;_ IIT GPU" in html or ">_ IIT GPU" in html
    assert "<link" not in html and "<style" not in html and "<img" not in html
    assert "\n" not in subject and text.strip()


def test_contact_line_only_when_set():
    _, html, text = templates.render("test", {}, SETTINGS)
    assert "Questions?" not in html and "Questions?" not in text
    _, html, text = templates.render("test", {}, SETTINGS, contact_email="help@x.org")
    assert 'Questions? Contact <a href="mailto:help@x.org"' in html
    assert "Questions? Contact help@x.org" in text


def test_script_in_a_name_is_escaped_everywhere():
    ctx = {"application": {**APP, "full_name": "<script>alert(1)</script>"}}
    _, html, text = templates.render("application_received_admin", ctx, SETTINGS,
                                     contact_email="a<b>@x.org")
    assert "<script>" not in html and "&lt;script&gt;" in html
    assert "<b>" not in html
    assert "<script>alert(1)</script>" in text


def test_text_part_has_the_link_and_html_has_a_button():
    _, html, text = templates.render("set_password", {"link": LINK}, SETTINGS)
    assert LINK in text
    assert re.search(r'<td[^>]*background-color:#8B9CFF[^>]*>\s*<a href="[^"]*token=abc&amp;x=1"',
                     html)


def test_secondary_links_are_hairline_divided():
    from sdweb.mail import layout

    page = layout.wrap(cluster="C", heading="H", paragraphs=["p"], primary=("Go", "https://a/b"),
                       secondary=[("One", "https://a/1"), ("Two", "https://a/2")], contact=None)
    assert page.count("border-top:1px solid #E3E7EE;padding:12px 0") == 2
    assert 'href="https://a/1"' in page and "background-color:#8B9CFF" in page


def test_a_password_in_the_context_is_refused():
    with pytest.raises(ValueError, match="password"):
        templates.render("set_password", {"link": LINK, "password": "x"}, SETTINGS)
