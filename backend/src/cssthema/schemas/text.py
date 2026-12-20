"""Tekst in een antwoord die de server schrijft (een reden, opmerking of valkuil).

`Translated` geeft die tekst bij het serialiseren in de taal van het request (`locales`,
`Accept-Language`): eerst `locales/teksten/`, dan `locales/problems/`. In het Nederlands of
zonder vertaling blijft de brontekst staan.
"""

from typing import Annotated

from pydantic import PlainSerializer

from cssthema import locales


def _in_language(value: str) -> str:
    return locales.translate_current(value)


def _list_in_language(values: list[str]) -> list[str]:
    return [locales.translate_current(value) for value in values]


Translated = Annotated[str, PlainSerializer(_in_language, return_type=str)]
TranslatedList = Annotated[list[str], PlainSerializer(_list_in_language, return_type=list[str])]
