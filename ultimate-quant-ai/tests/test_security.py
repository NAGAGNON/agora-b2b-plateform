from __future__ import annotations

import json
import logging
import os
import stat

import pytest

from uqai.config import LiveConfig
from uqai.data.db import Database
from uqai.security import ApiAuth, LiveAuthorization, Vault, VaultError, redact, register_secret, RedactingFilter
from uqai.types import Mode


def test_vault_roundtrip_wrong_passphrase_and_file_hygiene(tmp_path):
    v = Vault(tmp_path / "secrets.enc")
    v.init("correct horse battery")
    v.set("kraken_key", "KEY-ABCDEF123456")
    v.set("kraken_secret", "SECRET/with+base64==")
    raw = (tmp_path / "secrets.enc").read_text()
    assert "KEY-ABCDEF123456" not in raw and "SECRET" not in raw                       # nothing readable on disk
    assert stat.S_IMODE(os.stat(tmp_path / "secrets.enc").st_mode) == 0o600
    assert json.loads(raw)["names"] == ["kraken_key", "kraken_secret"]                   # names are listable without the passphrase
    w = Vault(tmp_path / "secrets.enc")
    assert w.names() == ["kraken_key", "kraken_secret"]
    with pytest.raises(VaultError):
        w.get("kraken_key")                                                              # locked
    with pytest.raises(VaultError, match="wrong passphrase"):
        w.unlock("not the passphrase")
    w.unlock("correct horse battery")
    assert w.get("kraken_secret") == "SECRET/with+base64=="
    w.delete("kraken_key")
    assert Vault(tmp_path / "secrets.enc").names() == ["kraken_secret"]


def test_vault_refuses_weak_passphrase_and_overwrite(tmp_path):
    v = Vault(tmp_path / "s.enc")
    with pytest.raises(VaultError):
        v.init("short")
    v.init("long enough passphrase")
    with pytest.raises(VaultError):
        Vault(tmp_path / "s.enc").init("another long passphrase")


def test_corrupt_vault_is_reported_not_crashed(tmp_path):
    p = tmp_path / "s.enc"
    p.write_text("{not json")
    with pytest.raises(VaultError, match="corrupt"):
        Vault(p).unlock("whatever passphrase")


def test_redaction_masks_registered_values_and_common_patterns():
    register_secret("SUPERSECRETVALUE99")
    assert "SUPERSECRETVALUE99" not in redact("sent key SUPERSECRETVALUE99 to host")
    assert redact('headers={"API-Key": "abcd1234efgh5678"}') .count("abcd1234efgh5678") == 0
    assert "eyJhbGciOiJIUzI1NiJ9abcdef" not in redact("Authorization: Bearer eyJhbGciOiJIUzI1NiJ9abcdef")
    assert redact("balance is 300 EUR") == "balance is 300 EUR"                              # ordinary text is untouched


def test_log_filter_scrubs_formatted_records():
    register_secret("TOPSECRET-TOKEN-1")
    rec = logging.LogRecord("x", logging.INFO, "f", 1, "calling with %s", ("TOPSECRET-TOKEN-1",), None)
    assert RedactingFilter().filter(rec) and "TOPSECRET-TOKEN-1" not in rec.getMessage()


def test_api_token_is_stored_hashed_verified_in_constant_time_and_rate_limited(tmp_path):
    t = [1000.0]
    a = ApiAuth(tmp_path / "tok", max_failures=3, window_s=60, clock=lambda: t[0])
    token = a.create_token()
    assert token not in (tmp_path / "tok").read_text()
    assert a.verify(token, "ip1") == (True, "")
    for _ in range(3):
        assert not a.verify("wrong", "ip2")[0]
    ok, why = a.verify(token, "ip2")                                                      # even the right token is refused while locked out
    assert not ok and "too many" in why
    t[0] += 61
    assert a.verify(token, "ip2")[0]
    assert not ApiAuth(tmp_path / "missing").verify("x")[0]


def make_auth(live=None, now=None):
    db = Database(":memory:")
    clock = [1_800_000_000_000]
    return db, clock, LiveAuthorization(db, live or LiveConfig(spot_enabled=True), lambda: clock[0])


def test_live_authorization_needs_the_exact_fresh_phrase():
    db, clock, auth = make_auth()
    gate = auth.gate_for(Mode.LIVE_SPOT)
    assert gate()[0] is False
    phrase = auth.request(Mode.LIVE_SPOT)
    assert phrase.startswith("ACTIVER LE TRADING REEL LIVE_SPOT ") and auth.status()["armed"] is False
    assert auth.confirm("yes")[0] is False and auth.confirm(phrase.lower())[0] is False
    ok, msg = auth.confirm(phrase)
    assert ok and gate() == (True, "authorised") and auth.status()["armed"]
    assert auth.confirm(phrase)[0] is False                                              # the phrase is single-use
    actions = [r["action"] for r in db.query("SELECT action FROM audit")]
    assert "live.authorization.granted" in actions and "live.authorization.refused" in actions


def test_phrase_and_authorization_expire_and_can_be_revoked():
    db, clock, auth = make_auth(LiveConfig(spot_enabled=True, authorization_ttl_h=1))
    phrase = auth.request(Mode.LIVE_SPOT)
    clock[0] += 6 * 60_000
    assert "expired" in auth.confirm(phrase)[1]
    phrase = auth.request(Mode.LIVE_SPOT)
    assert auth.confirm(phrase)[0]
    gate = auth.gate_for(Mode.LIVE_SPOT)
    clock[0] += 3_599_000
    assert gate()[0]
    clock[0] += 2_000
    assert not gate()[0]                                                                   # an hour later the bot is disarmed on its own
    phrase = auth.request(Mode.LIVE_SPOT)
    auth.confirm(phrase)
    auth.revoke()
    assert not gate()[0]


def test_config_switch_and_mode_binding_cannot_be_bypassed_by_the_authorisation():
    db, clock, auth = make_auth(LiveConfig(spot_enabled=False))
    auth.confirm(auth.request(Mode.LIVE_SPOT))
    assert "disabled in the configuration" in auth.gate_for(Mode.LIVE_SPOT)()[1]
    db2, _, auth2 = make_auth(LiveConfig(spot_enabled=True, derivatives_enabled=True))
    auth2.confirm(auth2.request(Mode.LIVE_SPOT))
    assert auth2.gate_for(Mode.LIVE_SPOT)()[0] and not auth2.gate_for(Mode.LIVE_DERIVATIVES)()[0]
    with pytest.raises(ValueError):
        auth2.request(Mode.PAPER)
