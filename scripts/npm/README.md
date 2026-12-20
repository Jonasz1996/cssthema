# Putting the rule in all proxy hosts

[Nederlands](README.nl.md)

`regel.py` puts the cssthema rule in the *Advanced* tab of your proxy hosts in Nginx Proxy
Manager, through the NPM API. That way you do not have to paste it about 100 times. Per host it
removes the old theme rules and puts the rule in their place. Everything else in *Advanced*
stays: Authentik, your own `location` blocks, comments.

Needed: Python 3.9 or newer, nothing else. Run it on a machine that reaches the NPM admin page,
for example the LXC: `python3 /opt/cssthema/scripts/npm/regel.py ...`.

## Before you start

`css.example.com` already points to cssthema and the `*` link exists (see
[Reverse proxy](../../docs/reverse-proxy.md)):

```bash
curl -sI 'https://css.example.com/host/*.css'   # 200, content-type: text/css
```

If the CSS still comes from the old server, every app loads a file that does not exist there
after the rule: all themes gone, while NPM reports the hosts as *Online*. The script checks this
itself too. If it is wrong, the dry run says so, and `--toepassen` asks whether you want to
continue anyway.

## How to go about it

1. **Dry run.** It changes nothing in NPM:

   ```bash
   python3 regel.py --npm http://IP-OF-NPM:81 \
     --basis https://css.example.com --dashboard 192.0.2.54 \
     --uitsluiten authentik.example.com,nginx.example.com,nginx01.example.com,allow.example.com,aiverslag.example.com,vaultwarden \
     --hosts-conf oude-links.conf
   ```

   The script asks for your NPM email address and password, and the code from your
   authenticator app if you have two-step verification on. None of it is stored. Then it shows
   per host what changes (a diff) and a summary: *changed*, *already fine* and *skipped*, with
   the reason.

   `--hosts-conf` writes to `oude-links.conf` which themes and scripts the old rule loaded per
   host. Only use it in this step: if the file already exists, the script stops, so this
   overview from before the change stays.

2. **Keeping the old links.** During the rollout you already pasted `themes/hosts-modules.conf`
   in step 4 under **Hosts → Import**; the other hosts follow `*`. `oude-links.conf` is then only
   for reference: what each host loaded before. So do not paste it in full under *Import*. Then
   the old links (for example `proxmox.css`, without script) would replace the modules from
   `hosts-modules.conf`, because *Overwrite existing* is on by default, and every host that now
   follows `*` would get its old theme back. If you want that for a few hosts anyway, paste only
   their lines, with *Overwrite existing* off.

3. **One host.** Use the same options without `--hosts-conf`, plus
   `--host proxmox100.example.com --toepassen`, and check that the app looks right.

4. **The rest.** The same options without `--hosts-conf`, plus `--toepassen` (without `--host`).
   Hosts that are already fine are left alone.

With `--toepassen` the script first stores the current *Advanced* text of every host that
changes in `npm-advanced-backup-<date>-<time>.json`. Only you can read that file; do not share
it, because *Advanced* can contain passwords or tokens. After each host it checks that NPM still
reports the host as *Online*. If nginx rejects the new config, it puts the old one back right
away and stops.

**Restoring:**

```bash
python3 regel.py --npm http://IP-OF-NPM:81 --terugzetten npm-advanced-backup-20261017-201500.json
```

With `--host <name>` you restore one. This overwrites *Advanced* of those hosts with the version
from the backup.

## Fixed links per app (`--per-app`)

With `--per-app` the script does not put a rule with `$host` in each host, but a fixed block with
one link per theme and script of its link on the **Hosts** page (own row, otherwise `*`): the
same block as the **⧉ NPM config** button. Explained in
[docs/reverse-proxy.md](../../docs/reverse-proxy.md).

The script reads the links from the dashboard. Run it on the LXC; the only thing to change is
the address of NPM on the first line.

```bash
# The address of your NPM admin page (port 81). Replace it with what is in your address bar
# when you open NPM; https://nginx.example.com is your admin host in NPM.
NPM_ADRES=https://nginx.example.com

# Dry run for one host: changes nothing.
python3 /opt/cssthema/scripts/npm/regel.py --npm "$NPM_ADRES" \
  --basis https://cssthema.example.com --dashboard 192.0.2.154 \
  --per-app --cssthema http://192.0.2.154 \
  --host proxmox100.example.com
```

- **Really set one host:** the same command with `--toepassen` added.
- **All hosts, dry run first:** leave out `--host proxmox100.example.com`, and add the
  `--uitsluiten` from step 1 above. If the diff is right, run it again with `--toepassen`.
- **cssthema asks for a login** (`AUTH_MODE=lokaal` or `oidc`): then the script cannot fetch the
  links. Open the **Hosts** page, card *Rule for NPM*, and click **Links for regel.py**. Copy the
  file to the LXC and use `--koppelingen cssthema-koppelingen.json` instead of
  `--cssthema http://192.0.2.154`.
- **Back to the rule with `$host`:** run the script without `--per-app`. A fixed block sits
  between `# cssthema` and `# /cssthema` and is simply replaced.
- **Skipped** with `koppeling … staat uit in cssthema` (link off), `geen koppeling in cssthema
  (ook geen *)` (no link, not even `*`) or `niets te laden` (nothing to load): turn the link on
  on *Hosts* or give it themes, and run again.

If a host links to a theme or script that is not on cssthema (not published, or a typo on
*Hosts*), the summary reports it under *Let op* (attention) per host: that link gives a 404 in
the app. The **⧉ NPM config** button shows the same.

After changing the themes of a host on *Hosts*, run it again: only the hosts whose block changed
are *changed*. The check on *Hosts* reports an outdated block (*Fixed block outdated*).

## What it changes

Removed, only at server level (not inside a `location`):

- `sub_filter` rules with links to your CSS domain (`--basis`), to cssthema, to `/alg-thema/` or
  with `$host`;
- `sub_filter_once` and `proxy_set_header Accept-Encoding ""`;
- an old `location ^~ /alg-thema/ { … }`;
- an earlier `# cssthema` … `# /cssthema` block.

Added: the rule from cssthema (**Hosts** page), in the place of the first old rule, otherwise at
the end. Hosts with a `location ^~ /alg-thema/` or with links to `/alg-thema/` (apps with a
strict CSP) get the own-domain variant, **CSS only**. With `--met-script` they get the script
too; only do that per app (`--host`) and never on a password vault. If the variant with script
is already there, it stays.

## What it skips

| reason | what you do |
|---|---|
| `nooit: domein van --basis`, `nooit: dashboard`, `nooit: beheer van NPM (poort 81)` | nothing: those never get the rule. A proxy host to port 81 is the NPM admin page itself |
| `uitgesloten (--uitsluiten)` | nothing. `--uitsluiten vault` skips every host whose name contains `vault` |
| `uitgeschakeld in NPM`, `offline in NPM` | fix the host in NPM first, then again |
| `handmatig nakijken: sub_filter binnen een eigen location /` or `… location / met Authentik` | remove the theme rules in that `location / { … }` (`sub_filter`, `sub_filter_once`, `proxy_set_header Accept-Encoding ""`) and run the script again. Only if it is the old snippet from *Import → Scripts* (without Authentik) may the whole block go: then NPM's `location /` comes back, with the Access List |
| `handmatig nakijken: sub_filter met andere links (theme-park.dev)` | a `sub_filter` that is not from cssthema: decide yourself. If they are old theme links after all (for example an IP of your old CSS server), pass that domain with `--oud-domein 192.0.2.64:18358` |
| `handmatig nakijken: ongewone opmaak …` | rare: the script is not sure the rule ends up at server level. Put the old theme rules each on a line of their own, outside every `location`, and run it again, or edit *Advanced* by hand |

## Options

| option | what |
|---|---|
| `--npm URL` | address of the NPM admin page, for example `http://192.0.2.10:81` |
| `--npm-gebruiker` | your NPM email address (asked otherwise). Also through `NPM_GEBRUIKER`, `NPM_WACHTWOORD` and `NPM_CODE`, as with `vastleggen.py` |
| `--basis URL` | `PUBLIC_BASE_URL` of cssthema |
| `--dashboard HOSTS` | `DASHBOARD_HOST` of cssthema (commas or spaces): the IP of the LXC if you open the dashboard on the LAN, otherwise the host name in NPM |
| `--uitsluiten a,b` | do not touch hosts whose name contains that; put the same hosts there as in `EXCLUDED_HOSTS` |
| `--oud-domein a,b` | extra domains whose links count as old theme links |
| `--per-app` | fixed links per host instead of the rule with `$host` |
| `--cssthema URL` | with `--per-app`: address of the dashboard, for example `http://192.0.2.154` |
| `--koppelingen FILE` | with `--per-app` and a login: the file from the *Links for regel.py* button |
| `--host NAME` | only this host |
| `--hosts-conf FILE` | the old links per host, for reference (always a new file) |
| `--met-script` | the script too for apps through the own domain |
| `--toepassen` | really change (otherwise only show) |
| `--backup FILE` | own name for the backup |
| `--terugzetten FILE` | restore a backup |

The script never shows the full *Advanced* text: only the changed lines, with one line before
and after.

Tests: `cd backend && uv run pytest ../scripts/npm -q`.
