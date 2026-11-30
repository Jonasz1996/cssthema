import { useI18n } from "@/lib/i18n";
import {
  Callout,
  Checkbox,
  Loading,
  PageHeader,
  Select,
  Table,
  type TableColumn,
  Tag,
  toast,
} from "@/components/ui";
import { errorText } from "@/features/themes/lib/errors";
import { ApiKeys } from "./ApiKeys";
import { type LoginEvent, type UserRow, useLoginEvents, useUpdateUser, useUsers } from "./queries";

const ROLES = ["admin", "editor", "viewer"] as const;

function when(value: string | null | undefined, locale: string): string {
  return value ? new Date(value).toLocaleString(locale === "nl" ? "nl-BE" : "en-GB") : "";
}

/**
 * Gebruikers (`/users`, alleen Admin): rol, bron (Authentik of lokaal), actief, en de recente
 * aanmeldingen uit de auditlog. Een Authentik-gebruiker volgt standaard zijn groepen; een rol
 * kiezen zet hem vast tot "volgt groepen" weer aan staat.
 */
export function UsersPage() {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const users = useUsers();
  const logins = useLoginEvents();
  const update = useUpdateUser();

  function save(user: UserRow, body: Parameters<typeof update.mutate>[0]["body"]) {
    update.mutate(
      { id: user.id, body },
      {
        onSuccess: () => toast.ok(t("users.saved", { name: user.display_name })),
        onError: (error) => toast.err(errorText(error, i18n)),
      },
    );
  }

  const columns: TableColumn<UserRow>[] = [
    {
      key: "name",
      header: t("users.name"),
      cell: (user) => (
        <>
          {user.display_name}
          {user.is_me && <Tag className="ml-1.5">{t("users.me")}</Tag>}
          {user.email && <div className="text-muted">{user.email}</div>}
        </>
      ),
    },
    {
      key: "source",
      header: t("users.source"),
      cell: (user) => (
        <>
          {t(`users.source_${user.source}`)}
          {user.mfa === false && (
            <Tag tone="warn" className="ml-1.5">
              {t("users.noMfa")}
            </Tag>
          )}
        </>
      ),
    },
    {
      key: "role",
      header: t("users.role"),
      cell: (user) => (
        <Select
          aria-label={t("users.role")}
          value={user.role}
          disabled={user.is_me || update.isPending}
          onChange={(event) => save(user, { role: event.target.value as UserRow["role"] })}
        >
          {ROLES.map((role) => (
            <option key={role} value={role}>
              {t(`users.role_${role}`)}
            </option>
          ))}
        </Select>
      ),
    },
    {
      key: "groups",
      header: t("users.followsGroups"),
      cell: (user) =>
        user.source === "oidc" ? (
          <Checkbox
            label={t("users.followsGroupsShort")}
            checked={user.follows_groups}
            disabled={user.is_me || update.isPending}
            onChange={(event) => save(user, { follows_groups: event.target.checked })}
          />
        ) : null,
    },
    {
      key: "active",
      header: t("users.active"),
      cell: (user) => (
        <Checkbox
          label={user.is_active ? t("users.activeOn") : t("users.activeOff")}
          checked={user.is_active}
          disabled={user.is_me || update.isPending}
          onChange={(event) => save(user, { is_active: event.target.checked })}
        />
      ),
    },
    {
      key: "last",
      header: t("users.lastLogin"),
      cell: (user) => when(user.last_login_at, locale),
    },
  ];

  const logColumns: TableColumn<LoginEvent>[] = [
    { key: "at", header: t("users.when"), cell: (event) => when(event.at, locale) },
    { key: "who", header: t("users.name"), cell: (event) => event.display_name },
    {
      key: "what",
      header: t("users.what"),
      cell: (event) => <Tag tone={event.ok ? "default" : "err"}>{event.action}</Tag>,
    },
    { key: "ip", header: "IP", cell: (event) => event.ip },
    {
      key: "detail",
      header: t("users.detail"),
      cell: (event) =>
        Object.keys(event.detail).length ? (
          <code className="text-[11.5px] text-muted">{JSON.stringify(event.detail)}</code>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader title={t("users.title")} hint={t("users.hint")} />
      {users.isPending ? (
        <Loading />
      ) : users.isError ? (
        <Callout tone="err">{errorText(users.error, i18n)}</Callout>
      ) : (
        <Table
          caption={t("users.title")}
          columns={columns}
          rows={users.data}
          rowKey={(user) => user.id}
        />
      )}
      <h2 className="mt-8 mb-1 text-[14px] font-normal text-muted">{t("users.loginsTitle")}</h2>
      {logins.isPending ? (
        <Loading />
      ) : logins.isError ? (
        <Callout tone="err">{errorText(logins.error, i18n)}</Callout>
      ) : (
        <Table
          caption={t("users.loginsTitle")}
          columns={logColumns}
          rows={logins.data}
          rowKey={(event, index) => `${event.at}-${index}`}
          empty={t("users.noLogins")}
          scroll
        />
      )}
      <ApiKeys />
    </>
  );
}
