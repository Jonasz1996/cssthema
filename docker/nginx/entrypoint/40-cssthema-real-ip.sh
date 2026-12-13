#!/bin/sh
# Schrijft de set_real_ip_from-regels voor nginx op basis van TRUSTED_PROXIES:
# komma- of spatiegescheiden IP's/CIDR's van de reverse proxy (NPM) vóór cssthema.
# Standaard alleen Docker-netwerken (172.16.0.0/12). Draait NPM op een andere machine
# of in een LXC, zet dan zijn IP erbij, bv. TRUSTED_PROXIES=172.16.0.0/12,192.168.1.10
#
# Daarnaast $ct_trusted_peer: 1 als de TCP-verbinding van zo'n adres of van deze machine
# zelf komt. cssthema.conf laat /api/ (lezen en schrijven) alleen dan toe. Staat het dashboard
# achter Authentik, zet dan alleen NPM hier: wie poort 80 rechtstreeks bereikt, omzeilt
# Authentik zo niet. Open je het dashboard op het LAN (DASHBOARD_HOST is het IP van deze
# machine), zet dan het netwerk van je pc hier, bv. TRUSTED_PROXIES=192.168.10.0/24.
#
# En $ct_http_allowed uit HTTP_ALLOW_FROM (pentest 13/12): wie poort 80 mag bereiken, op het
# adres van de verbinding zelf. Leeg (standaard) is iedereen, zoals vroeger. Zet je het, dan
# NPM en het netwerk van je pc, bv. HTTP_ALLOW_FROM=192.168.10.0/24,192.168.0.5; deze machine
# zelf (127.0.0.1, ::1) mag altijd. Alle andere verbindingen sluit nginx zonder antwoord (444).
set -eu
out=${CSSTHEMA_REAL_IP_CONF:-/etc/nginx/conf.d/00-real-ip.conf}
proxies=$(printf %s "${TRUSTED_PROXIES:-172.16.0.0/12}" | tr ',' ' ')
allow=$(printf %s "${HTTP_ALLOW_FROM:-}" | tr ',' ' ')
geo=""
{
    echo "# Gegenereerd door 40-cssthema-real-ip.sh uit TRUSTED_PROXIES."
    for cidr in $proxies; do
        case "$cidr" in
            *[!0-9A-Fa-f.:/]*)
                echo "40-cssthema-real-ip.sh: ongeldige waarde in TRUSTED_PROXIES: $cidr" >&2
                exit 1
                ;;
        esac
        echo "set_real_ip_from $cidr;"
        case "$cidr" in
            127.0.0.1 | 127.0.0.1/32 | ::1 | ::1/128) ;; # staat al in de geo hieronder
            *) geo="$geo    $cidr 1;
" ;;
        esac
    done
    echo
    # $realip_remote_addr: het adres van de verbinding zelf. $remote_addr is na real_ip al
    # de client uit X-Forwarded-For, en die kan iedereen verzinnen.
    # shellcheck disable=SC2016 # nginx-variabelen, geen shell
    echo 'geo $realip_remote_addr $ct_trusted_peer {'
    echo "    default 0;"
    echo "    127.0.0.1 1;"
    echo "    ::1 1;"
    printf %s "$geo"
    echo "}"
    echo
    # shellcheck disable=SC2016 # nginx-variabelen, geen shell
    echo 'geo $realip_remote_addr $ct_http_allowed {'
    if [ -z "$allow" ]; then
        echo "    default 1;"
    else
        echo "    default 0;"
        echo "    127.0.0.1 1;"
        echo "    ::1 1;"
        for cidr in $allow; do
            case "$cidr" in
                *[!0-9A-Fa-f.:/]*)
                    echo "40-cssthema-real-ip.sh: ongeldige waarde in HTTP_ALLOW_FROM: $cidr" >&2
                    exit 1
                    ;;
                127.0.0.1 | 127.0.0.1/32 | ::1 | ::1/128) ;;
                *) echo "    $cidr 1;" ;;
            esac
        done
    fi
    echo "}"
} >"$out"
