# Backup and restore

A backup holds the database, the uploaded and hand-made CSS files, and the configuration with
its secrets. Store backups outside the host.

## Debian

`install.sh` sets up a nightly backup (about 03:30) and makes one before every update. The last
14 are kept in `/var/backups/cssthema/` (change with `BACKUP_DIR` and `BACKUP_KEEP`).

| What | Command |
| --- | --- |
| Make a backup now | `cssthema-backup` |
| List backups | `cssthema-backup lijst` |
| Restore | `cssthema-backup terugzetten <folder>` |
| Test-restore into a separate database | `cssthema-backup controleren` |

## Docker

In the folder with `compose.yaml` (`/opt/cssthema`):

```bash
mkdir -p backups
docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > backups/database.dump
tar czf backups/files.tar.gz .env css-files
```

Restore into a fresh install (same version):

```bash
docker compose up -d postgres
docker compose exec -T postgres sh -c 'pg_restore --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backups/database.dump
docker compose up -d
```

## ClusterForge

ClusterForge makes a backup on every node before each update. Restore with its command
*Back-up van vóór de update terugzetten*.
