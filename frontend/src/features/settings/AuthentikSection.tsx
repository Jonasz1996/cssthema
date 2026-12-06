import { type FormEvent, useState } from "react";
import { isApiError } from "@/api/client";
import {
  type SsoSettings,
  testSsoIssuer,
  useSaveSsoSettings,
  useSsoSettings,
} from "@/api/queries/security";
import {
  Button,
  Callout,
  Category,
  Checkbox,
  Code,
  Field,
  Input,
  Loading,
  PasswordInput,
  Tag,
  toast,
} from "@/components/ui";
import { copyText } from "@/features/themes/lib/clipboard";
import { useI18n } from "@/lib/i18n";

function errorText(error: unknown): string {
  if (isApiError(error)) return error.detail ?? error.title;
  return error instanceof Error ? error.message : String(error);
}

const groups = (value: string) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

interface Form {
  enabled: boolean;
  issuer: string;
  client_id: string;
  client_secret: string;
  redirect_uri: string;
  admin_groups: string;
  editor_groups: string;
  viewer_groups: string;
  logout_at_provider: boolean;
  auto_create: boolean;
}

function toForm(data: SsoSettings): Form {
  return {
    enabled: data.enabled,
    issuer: data.issuer,
    client_id: data.client_id || "cssthema",
    client_secret: "",
    redirect_uri: data.redirect_uri,
    admin_groups: data.admin_groups.join(", "),
    editor_groups: data.editor_groups.join(", "),
    viewer_groups: data.viewer_groups.join(", "),
    logout_at_provider: data.logout_at_provider,
    auto_create: data.auto_create,
  };
}

/**
 * Beheer > Authentik: OIDC instellen zonder env-variabelen (alleen Admin). Het client secret
 * gaat er alleen in; de api bewaart het versleuteld en geeft het nooit terug. Authentik is
 * altijd een extra aanmeldweg: lokaal aanmelden met wachtwoord + MFA blijft werken.
 */
export function AuthentikSection() {
  const { t } = useI18n();
  const query = useSsoSettings();
  if (query.isError && isApiError(query.error) && query.error.status === 403) return null;
  return (
    <Category
      title={t("beheer.authentik")}
      meta={
        query.data ? (
          <Tag tone={query.data.active ? "ok" : undefined} data-testid="sso-status">
            {query.data.active ? t("beheer.authentikOn") : t("beheer.authentikOff")}
          </Tag>
        ) : null
      }
      defaultOpen={false}
      storageKey="cssthema.beheer.authentik"
    >
      <div className="px-3.5 pb-3" data-testid="authentik-settings">
        {query.isPending ? (
          <Loading />
        ) : !query.data ? (
          <p className="m-0 text-err">{errorText(query.error)}</p>
        ) : (
          // Alleen na een bewaring opnieuw opbouwen, niet bij elke refetch (bv. terug naar dit
          // venster): anders gingen getypte velden verloren en werd leeg bewaard (bug 6/12).
          <AuthentikForm key={query.data.updated_at ?? "nieuw"} data={query.data} />
        )}
      </div>
    </Category>
  );
}

function AuthentikForm({ data }: { data: SsoSettings }) {
  const { t } = useI18n();
  const save = useSaveSsoSettings();
  const [form, setForm] = useState<Form>(() => toForm(data));
  const [testing, setTesting] = useState(false);
  const readOnly = data.source === "omgeving";
  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const redirect = form.redirect_uri.trim() || data.redirect_uri_default;

  const issuerMissing = form.enabled && !form.issuer.trim();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (issuerMissing) {
      toast.err(t("beheer.authentikIssuerRequired"));
      return;
    }
    save.mutate(
      {
        enabled: form.enabled,
        issuer: form.issuer.trim(),
        client_id: form.client_id.trim(),
        client_secret: form.client_secret.trim() || null,
        redirect_uri: form.redirect_uri.trim(),
        admin_groups: groups(form.admin_groups),
        editor_groups: groups(form.editor_groups),
        viewer_groups: groups(form.viewer_groups),
        logout_at_provider: form.logout_at_provider,
        auto_create: form.auto_create,
      },
      {
        onSuccess: (saved) =>
          toast.ok(saved.active ? t("beheer.authentikSavedOn") : t("beheer.authentikSaved")),
        onError: (error) => toast.err(errorText(error)),
      },
    );
  };

  const test = async () => {
    setTesting(true);
    try {
      const result = await testSsoIssuer(form.issuer.trim());
      if (result.reachable) toast.ok(t("beheer.authentikTestOk", { ms: result.ms }));
      else toast.err(t("beheer.authentikTestFail", { error: result.error ?? "?" }));
    } catch (error) {
      toast.err(errorText(error));
    } finally {
      setTesting(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-3" aria-label={t("beheer.authentik")}>
      <p className="m-0 text-[12.5px] text-muted">{t("beheer.authentikHint")}</p>
      {readOnly && <Callout data-testid="sso-from-env">{t("beheer.authentikFromEnv")}</Callout>}
      {data.auth_mode === "geen" && <Callout tone="mid">{t("beheer.authentikNoLogin")}</Callout>}
      {data.secret_set && !data.secret_ok && !readOnly && (
        <Callout tone="err">{t("beheer.authentikSecretUnreadable")}</Callout>
      )}
      <fieldset disabled={readOnly || save.isPending} className="m-0 grid gap-3 border-0 p-0">
        <Checkbox
          label={t("beheer.authentikEnabled")}
          checked={form.enabled}
          onChange={(e) => set("enabled", e.target.checked)}
          data-testid="sso-enabled"
        />
        <Field label={t("beheer.authentikIssuer")} hint={t("beheer.authentikIssuerHint")}>
          <div className="flex flex-wrap gap-2">
            <Input
              className="min-w-0 flex-1"
              value={form.issuer}
              placeholder="https://authentik.jbogaert.be/application/o/cssthema/"
              onChange={(e) => set("issuer", e.target.value)}
              autoComplete="off"
              aria-invalid={issuerMissing || undefined}
              data-testid="sso-issuer"
            />
            <Button
              type="button"
              variant="alt"
              size="sm"
              disabled={!form.issuer.trim() || testing}
              onClick={() => void test()}
            >
              {t("beheer.authentikTest")}
            </Button>
          </div>
        </Field>
        {issuerMissing && !readOnly && (
          <p className="m-0 text-[12.5px] text-err" role="alert" data-testid="sso-issuer-required">
            {t("beheer.authentikIssuerRequired")}
          </p>
        )}
        <Field label={t("beheer.authentikClientId")}>
          <Input
            value={form.client_id}
            onChange={(e) => set("client_id", e.target.value)}
            autoComplete="off"
            data-testid="sso-client-id"
          />
        </Field>
        <Field
          label={t("beheer.authentikSecret")}
          hint={data.secret_set ? t("beheer.authentikSecretKept") : t("beheer.authentikSecretHint")}
        >
          <PasswordInput
            value={form.client_secret}
            placeholder={data.secret_set ? "••••••••" : ""}
            onChange={(e) => set("client_secret", e.target.value)}
            autoComplete="new-password"
            data-testid="sso-secret"
          />
        </Field>
        <div className="text-[12.5px]">
          <span className="text-muted">{t("beheer.authentikRedirect")}</span>{" "}
          <Code data-testid="sso-redirect">{redirect}</Code>{" "}
          <Button
            type="button"
            variant="mini"
            onClick={() =>
              void copyText(redirect).then((ok) =>
                ok
                  ? toast.ok(t("beheer.authentikCopied"))
                  : toast.err(t("beheer.systemCopyFailed")),
              )
            }
          >
            ⧉
          </Button>
        </div>
        <div className="text-[12.5px]">
          <span className="text-muted">{t("beheer.authentikLaunch")}</span>{" "}
          <Code data-testid="sso-launch">{data.launch_url}</Code>{" "}
          <Button
            type="button"
            variant="mini"
            onClick={() =>
              void copyText(data.launch_url).then((ok) =>
                ok
                  ? toast.ok(t("beheer.authentikCopied"))
                  : toast.err(t("beheer.systemCopyFailed")),
              )
            }
          >
            ⧉
          </Button>
          <div className="text-muted">{t("beheer.authentikLaunchHint")}</div>
        </div>
        <p className="m-0 text-[12.5px]" data-testid="sso-linked-count">
          {data.linked_accounts === 0
            ? t("beheer.authentikLinkedNone")
            : t("beheer.authentikLinkedCount", { count: data.linked_accounts })}
        </p>
        <Field label={t("beheer.authentikRedirectOverride")}>
          <Input
            value={form.redirect_uri}
            placeholder={data.redirect_uri_default}
            onChange={(e) => set("redirect_uri", e.target.value)}
            autoComplete="off"
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("beheer.authentikGroupsAdmin")}>
            <Input
              value={form.admin_groups}
              onChange={(e) => set("admin_groups", e.target.value)}
            />
          </Field>
          <Field label={t("beheer.authentikGroupsEditor")}>
            <Input
              value={form.editor_groups}
              onChange={(e) => set("editor_groups", e.target.value)}
            />
          </Field>
          <Field label={t("beheer.authentikGroupsViewer")}>
            <Input
              value={form.viewer_groups}
              onChange={(e) => set("viewer_groups", e.target.value)}
            />
          </Field>
        </div>
        <Checkbox
          label={t("beheer.authentikLogout")}
          checked={form.logout_at_provider}
          onChange={(e) => set("logout_at_provider", e.target.checked)}
        />
        <Checkbox
          label={t("beheer.authentikAutoCreate")}
          checked={form.auto_create}
          onChange={(e) => set("auto_create", e.target.checked)}
          data-testid="sso-auto-create"
        />
        <p className="m-0 text-[12px] text-muted">{t("beheer.authentikAutoCreateHint")}</p>
        {!readOnly && (
          <div>
            <Button type="submit" disabled={save.isPending} data-testid="sso-save">
              {t("beheer.authentikSave")}
            </Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}
