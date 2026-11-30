import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { api, send } from "@/api/client";
import type { components } from "@/api/schema";
import {
  Button,
  Callout,
  Checkbox,
  Code,
  Input,
  Loading,
  Pre,
  Table,
  type TableColumn,
  Tag,
  toast,
} from "@/components/ui";
import { copyText } from "@/features/themes/lib/clipboard";
import { errorText } from "@/features/themes/lib/errors";
import { useI18n } from "@/lib/i18n";

type ApiKeyRow = components["schemas"]["ApiKeyOut"];
const KEYS = ["api-keys"] as const;

function when(value: string | null | undefined, locale: string): string {
  return value ? new Date(value).toLocaleDateString(locale === "nl" ? "nl-BE" : "en-GB") : "";
}

/** API-keys voor scripts: maken (geheim één keer zichtbaar), bekijken en intrekken. */
export function ApiKeys() {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const client = useQueryClient();
  const keys = useQuery({
    queryKey: KEYS,
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/api-keys", { signal }))).data,
  });
  const [name, setName] = useState("");
  const [readOnly, setReadOnly] = useState(true);
  const [token, setToken] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: async () =>
      (
        await send(
          api.POST("/api/v1/api-keys", {
            body: { name, read_only: readOnly, expires_days: 365 },
          }),
        )
      ).data,
    onSuccess: (data) => {
      setToken(data.token);
      setName("");
      void client.invalidateQueries({ queryKey: KEYS });
    },
    onError: (error) => toast.err(errorText(error, i18n)),
  });
  const revoke = useMutation({
    mutationFn: async (id: string) =>
      send(api.DELETE("/api/v1/api-keys/{key_id}", { params: { path: { key_id: id } } })),
    onSuccess: () => {
      toast.ok(t("users.keyRevoked"));
      void client.invalidateQueries({ queryKey: KEYS });
    },
    onError: (error) => toast.err(errorText(error, i18n)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (name.trim()) create.mutate();
  }

  const columns: TableColumn<ApiKeyRow>[] = [
    {
      key: "name",
      header: t("users.name"),
      cell: (key) => (
        <>
          {key.name} <code className="text-[11.5px] text-muted">ct_{key.prefix}_…</code>
        </>
      ),
    },
    { key: "owner", header: t("users.keyOwner"), cell: (key) => key.owner },
    {
      key: "rights",
      header: t("users.keyRights"),
      cell: (key) =>
        key.revoked_at ? (
          <Tag tone="err">{t("users.keyRevokedTag")}</Tag>
        ) : (
          <Tag tone={key.read_only ? "default" : "mid"}>
            {key.read_only ? t("users.keyReadOnly") : t("users.keyWrite")}
          </Tag>
        ),
    },
    { key: "expires", header: t("users.keyExpires"), cell: (key) => when(key.expires_at, locale) },
    { key: "used", header: t("users.keyUsed"), cell: (key) => when(key.last_used_at, locale) },
    {
      key: "actions",
      header: "",
      cell: (key) =>
        key.revoked_at ? null : (
          <Button
            size="sm"
            variant="alt"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate(key.id)}
          >
            {t("users.keyRevoke")}
          </Button>
        ),
    },
  ];

  return (
    <section aria-labelledby="api-keys-title" className="mt-8">
      <h2 id="api-keys-title" className="mb-1 text-[14px] font-normal text-muted">
        {t("users.keysTitle")}
      </h2>
      <p className="text-muted">{t("users.keysHint")}</p>
      <form onSubmit={submit} className="mt-3 flex flex-wrap items-center gap-3">
        <Input
          aria-label={t("users.keyName")}
          placeholder={t("users.keyName")}
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="max-w-[260px]"
        />
        <Checkbox
          label={t("users.keyReadOnly")}
          checked={readOnly}
          onChange={(event) => setReadOnly(event.target.checked)}
        />
        <Button type="submit" size="sm" disabled={!name.trim() || create.isPending}>
          {t("users.keyCreate")}
        </Button>
      </form>
      {token && (
        <Callout tone="ok" className="mt-4" data-testid="new-api-key">
          <p>{t("users.keyOnce")}</p>
          <Pre className="my-2 select-all">
            <Code>{token}</Code>
          </Pre>
          <Button
            size="sm"
            variant="alt"
            onClick={async () => {
              if (await copyText(token)) toast.ok(t("users.keyCopied"));
            }}
          >
            {t("auth.copy")}
          </Button>
        </Callout>
      )}
      {keys.isPending ? (
        <Loading />
      ) : keys.isError ? (
        <Callout tone="err">{errorText(keys.error, i18n)}</Callout>
      ) : (
        <Table
          caption={t("users.keysTitle")}
          columns={columns}
          rows={keys.data}
          rowKey={(key) => key.id}
          empty={t("users.noKeys")}
        />
      )}
    </section>
  );
}
