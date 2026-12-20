# Bijwerken

**Beheer › Over & updates** toont de versie die draait, nieuwe releases met hun releasenotities, en
hoe deze installatie bijgewerkt wordt. Releases volgen [semantic versioning](https://semver.org);
de wijzigingen staan in de
[changelog](https://github.com/jbogaert-labs/cssthema/blob/main/CHANGELOG.md).


![About & updates](assets/screenshots/about-updates.png)

## Debian: één klik

Kies de release, vul je wachtwoord en MFA-code in en klik **Bijwerken naar …**. cssthema:

1. maakt een back-up van de database en de configuratie;
2. installeert de release;
3. controleert of de nieuwe versie gezond is;
4. draait automatisch terug (code en gegevens) als die controle mislukt.

Vink *Proefdraaien* aan om alleen te controleren of een update zou lukken. Met de hand:
`git -C /opt/cssthema fetch --tags && git -C /opt/cssthema checkout --detach <tag> && bash /opt/cssthema/deploy/debian/install.sh`.

## Docker

Draai het installatiescript opnieuw, of in de map met `compose.yaml` (`/opt/cssthema`):

```bash
docker compose pull && docker compose up -d
```

Wil je op een vaste versie blijven, zet dan `CSSTHEMA_VERSION` in `.env` op een release-tag zoals
`v1.2.3`. Databasemigraties lopen automatisch als de api start.

## ClusterForge

Niet via cssthema zelf bijwerken. In ClusterForge: **Clusters › cssthema › Specificatie ›
Wijzigen…**, zet **Versie van cssthema** op de release-tag of commit die **Over & updates** toont,
en dan **Plan bekijken › Toepassen**. ClusterForge werkt de nodes één voor één bij, telkens eerst
met een back-up.


## Crashlog en een bug melden

**Beheer › Over & updates › Crashlog** houdt de fouten van de api en de worker bij (in
`STORAGE_DIR/crashlog/`, hoogstens 512 kB per proces), met wachtwoorden, tokens en sleutels
gemaskeerd. Er wordt niets verstuurd. Zet het uit met **Fouten bijhouden**, download het met
**Exporteren** en gebruik **Bug melden op GitHub**: het bugformulier opent met je versie al
ingevuld; sleep het geëxporteerde bestand in het vak *Logs*. **Leegmaken** gooit de bewaarde
fouten weg.
