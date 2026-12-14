"""Testinstallatie 14/12: de systeemgebruiker "Beheerder" in een Engelse UI vertaald."""

import uuid

from cssthema import locales
from cssthema.repositories.users import DEV_USER_ID, shown_name
from cssthema.schemas.common import UserRef


def test_system_user_follows_the_request_language() -> None:
    locales.set_current("en")
    try:
        assert shown_name(DEV_USER_ID, "Beheerder") == "System"
        assert UserRef(id=DEV_USER_ID, display_name="Beheerder").model_dump()["display_name"] == (
            "System"
        )
        # Een echte gebruiker die zo heet, of een hernoemde systeemgebruiker: ongewijzigd.
        assert shown_name(uuid.uuid4(), "Beheerder") == "Beheerder"
        assert shown_name(DEV_USER_ID, "Jonas") == "Jonas"
    finally:
        locales.set_current(locales.SOURCE_LANGUAGE)
    assert shown_name(DEV_USER_ID, "Beheerder") == "Beheerder"
