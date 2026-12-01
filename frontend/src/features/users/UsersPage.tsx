import { useSearchParams } from "react-router";
import { downloadCsv } from "@/lib/csv";
import { useUrlText } from "@/lib/use-url-text";
import { useI18n } from "@/lib/i18n";
import {
  Button,
  Callout,
  Checkbox,
  ConfirmDialog,
  Input,
  Loading,
  PageHeader,
  Select,
  Table,
  type TableColumn,
  Tag,
  toast,
} from "@/components/ui";
import { errorText } from "@/features/themes/lib/errors";
import { formatDateTime, formatRelativeTime } from "@/features/themes/lib/format";
import {
  filterUsers,
  type RoleFilter,
  sortUsers,
  USER_SORTS,
  type UserSort,
  usersToCsv,
} from "./filter";
import { useState } from "react";
import {
  type LoginEvent,
  type UserRow,
  useLoginEvents,
  useSsoUnlinkUser,
  useUpdateUser,
  useUsers,
} from "./queries";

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
  // Zoeken en rol in de adresbalk (R8-8): `/users?q=jan&rol=viewer`.
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const roleParam = params.get("rol") ?? "";
  const role: RoleFilter = (ROLES as readonly string[]).includes(roleParam)
    ? (roleParam as RoleFilter)
    : "";
  const sortParam = params.get("sort") ?? "";
  const sort: UserSort = (USER_SORTS as readonly string[]).includes(sortParam)
    ? (sortParam as UserSort)
    : "naam";
  // R17-9: alleen accounts zonder MFA (`?mfa=nee`).
  const noMfa = params.get("mfa") === "nee";
  const shown = users.data ? sortUsers(filterUsers(users.data, query, role, noMfa), sort) : [];
  const setParam = (key: string, value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const [queryText, setQueryText] = useUrlText(query, (value) => setParam("q", value));
  const logins = useLoginEvents();
  const update = useUpdateUser();
  const unlink = useSsoUnlinkUser();
  const [unlinking, setUnlinking] = useState<UserRow | null>(null);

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
          {user.source === "lokaal" && user.sso_linked
            ? t("users.source_lokaalSso")
            : t(`users.source_${user.source}`)}
          {user.mfa === false && (
            <Tag tone="warn" className="ml-1.5">
              {t("users.noMfa")}
            </Tag>
          )}
          {user.sso_linked && !user.is_me && (
            <Button
              variant="mini"
              className="ml-1.5"
              aria-label={t("users.ssoUnlinkNamed", { name: user.display_name })}
              title={t("users.ssoUnlinkHint")}
              disabled={unlink.isPending}
              onClick={() => setUnlinking(user)}
            >
              ⛓ {t("users.ssoUnlink")}
            </Button>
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
      // R13-8: relatief ("3 dagen geleden"), de volledige datum als tooltip.
      cell: (user) =>
        user.last_login_at ? (
          <time dateTime={user.last_login_at} title={formatDateTime(user.last_login_at, locale)}>
            {formatRelativeTime(user.last_login_at, locale)}
          </time>
        ) : (
          ""
        ),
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
        <>
          <div role="search" className="mb-2 flex flex-wrap items-center gap-2">
            <Input
              type="search"
              data-slash-search
              aria-keyshortcuts="/"
              value={queryText}
              onChange={(event) => setQueryText(event.target.value)}
              placeholder={t("users.searchPlaceholder")}
              aria-label={t("users.search")}
              className="max-w-[320px] min-w-[180px] flex-1"
            />
            <Select
              value={role}
              onChange={(event) => setParam("rol", event.target.value)}
              aria-label={t("users.roleFilter")}
            >
              <option value="">{t("users.allRoles")}</option>
              {ROLES.map((value) => (
                <option key={value} value={value}>
                  {t(`users.role_${value}`)}
                </option>
              ))}
            </Select>
            <Select
              value={sort}
              onChange={(event) =>
                setParam("sort", event.target.value === "naam" ? "" : event.target.value)
              }
              aria-label={t("users.sortLabel")}
            >
              {USER_SORTS.map((value) => (
                <option key={value} value={value}>
                  {t(`users.sort_${value}`)}
                </option>
              ))}
            </Select>
            <Checkbox
              label={t("users.noMfaFilter")}
              checked={noMfa}
              onChange={(event) => setParam("mfa", event.target.checked ? "nee" : "")}
            />
            {shown.length > 0 && (
              <Button
                variant="mini"
                title={t("users.csvHint")}
                onClick={() => downloadCsv("cssthema-gebruikers", usersToCsv(shown))}
              >
                ⬇ {t("users.csv", { count: shown.length })}
              </Button>
            )}
          </div>
          <Table
            caption={t("users.title")}
            columns={columns}
            rows={shown}
            rowKey={(user) => user.id}
            empty={t("users.noMatch")}
          />
        </>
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
      <ConfirmDialog
        open={unlinking !== null}
        title={t("users.ssoUnlinkTitle", { name: unlinking?.display_name ?? "" })}
        confirmLabel={t("users.ssoUnlink")}
        tone="danger"
        busy={unlink.isPending}
        onCancel={() => setUnlinking(null)}
        onConfirm={() => {
          const user = unlinking;
          if (!user) return;
          unlink.mutate(user.id, {
            onSuccess: () => {
              setUnlinking(null);
              toast.ok(t("users.ssoUnlinked", { name: user.display_name }));
            },
            onError: (error) => toast.err(errorText(error, i18n)),
          });
        }}
      >
        {t("users.ssoUnlinkText")}
      </ConfirmDialog>
    </>
  );
}
