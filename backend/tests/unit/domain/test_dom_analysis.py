from cssthema.domain.dom_analysis import analyse

PAGE = """<!doctype html><html><head><style>:root{--pve-bg:#111}</style></head>
<body class="x-body"><div id="app" class="x-viewport">
<nav class="navbar"><a class="nav-link">A</a></nav>
<aside class="main-sidebar"><ul class="menu"><li>x</li></ul></aside>
<main><div class="card"><div class="card-body"><button class="btn btn-primary">Ok</button>
<form><input type="text"><input type="password"></form></div></div>
<table class="x-grid"><tr><td>1</td></tr></table></main></div>
<div data-v-1234 class="x-panel"></div></body></html>"""


def test_analyse_counts_classes_ids_and_variables() -> None:
    result = analyse(PAGE, [".a{--app-accent: red}"])
    assert result.classes["card"] == 1
    assert result.ids["app"] == 1
    assert result.variables == {"--app-accent": "red", "--pve-bg": "#111"}


def test_analyse_finds_components_structure_and_frameworks() -> None:
    result = analyse(PAGE)
    names = {c["name"] for c in result.components}
    assert {"navigatie", "zijbalk", "kaart", "knop", "formulier", "tabel", "login"} <= names
    assert result.structure[0] == "div#app.x-viewport"
    assert "  nav.navbar" in result.structure
    assert {"extjs", "bootstrap", "vue", "adminlte"} <= set(result.frameworks)


def test_analyse_survives_broken_html() -> None:
    result = analyse("<div class='a'><span class=b></div></p></body><<<")
    assert result.classes["a"] == 1 and result.classes["b"] == 1
