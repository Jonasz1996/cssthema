# Updating

**Admin › About & updates** shows the running version, new releases with their release notes,
and how this installation is updated. Releases follow [semantic versioning](https://semver.org);
the changes are in the
[changelog](https://github.com/jbogaert-labs/cssthema/blob/main/CHANGELOG.md).


![About & updates](assets/screenshots/about-updates.png)

## Debian: one click

Pick the release, enter your password and MFA code, and click **Update to …**. cssthema then:

1. makes a backup of the database and configuration;
2. installs the release;
3. checks that the new version is healthy;
4. rolls back automatically (code and data) if that check fails.

Tick *Dry run* to only check whether an update would work. By hand:
`git -C /opt/cssthema fetch --tags && git -C /opt/cssthema checkout --detach <tag> && bash /opt/cssthema/deploy/debian/install.sh`.

## Docker

Run the install script again, or in the folder with `compose.yaml` (`/opt/cssthema`):

```bash
docker compose pull && docker compose up -d
```

To stay on a fixed version, set `CSSTHEMA_VERSION` in `.env` to a release tag such as `v1.2.3`.
Database migrations run automatically when the api starts.

## ClusterForge

Do not update from cssthema itself. In ClusterForge (its screens are in Dutch): **Clusters ›
cssthema › Specificatie › Wijzigen…**, set **Versie van cssthema** to the release tag or commit
shown on **About & updates**, then **Plan bekijken › Toepassen**. ClusterForge updates the nodes one by one, each with a backup first.


## Crash log and reporting a bug

**Admin › About & updates › Crash log** keeps the errors of the api and the worker (in
`STORAGE_DIR/crashlog/`, at most 512 kB per process), with passwords, tokens and keys masked.
Nothing is sent anywhere. Turn it off with **Keep errors**, download it with **Export**, and use
**Report a bug on GitHub**: the bug form opens with your version filled in; drag the exported file
into its *Logs* box. **Clear** removes the kept errors.
