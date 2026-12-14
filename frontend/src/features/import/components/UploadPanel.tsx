import { type DragEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { lintIssuesOf } from "@/api/client";
import { useImportTheme, useThemes } from "@/api/queries/themes";
import type {
  ImportConflict,
  ImportOutcome,
  LintIssue,
  ScriptFile,
  Theme,
  ThemePage,
} from "@/api/types";
import { useShellCommand } from "@/app/shell-command";
import {
  Button,
  ButtonLink,
  Category,
  Code,
  Field,
  Input,
  ItemRow,
  Select,
  Tag,
  toast,
} from "@/components/ui";
import { ThemeStatusTags } from "@/features/themes/components/ThemeStatusTags";
import { editorPath } from "@/features/themes/lib/actions";
import { errorText } from "@/features/themes/lib/errors";
import { formatBytes } from "@/features/themes/lib/format";
import { fx } from "@/lib/fx";
import { type MessageKey, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useScriptUpload } from "../hooks/use-script-upload";
import { copyScriptUrl } from "../lib/copy-url";
import {
  SCRIPT_ERROR_KEYS,
  SCRIPT_SUFFIX,
  scriptTarget,
  type ScriptNameIssue,
  shellWord,
} from "../lib/scripts";
import { checkScriptSyntax } from "../lib/script-syntax";
import {
  ACCEPT,
  CONFLICT_CHOICES,
  fileKey,
  isThemeFile,
  mergeFiles,
  needsUnpacking,
  publishParam,
  type PublishChoice,
  type Unpacked,
  type UnpackErrorCode,
  unpackUpload,
  type UploadKind,
  uploadKind,
  uploadProblem,
  type UploadProblem,
} from "../lib/upload";
import { uploadDefaults } from "../lib/upload-defaults";
import { LintIssueList } from "./LintIssueList";

type UploadResult =
  | {
      id: number;
      file: string;
      kind: "theme";
      theme: Theme;
      created: boolean;
      /** `unchanged`: gelijk aan de laatste versie, er is niets opgeslagen of gepubliceerd. */
      outcome: ImportOutcome;
    }
  | { id: number; file: string; kind: "script"; script: ScriptFile; created: boolean }
  /** Script met een bestaande naam, en de gebruiker koos om niet te vervangen. */
  | { id: number; file: string; kind: "kept"; name: string }
  | { id: number; file: string; kind: "failed"; message: string; issues: LintIssue[] };

/** Link naar de tab Scripts (zelfde pagina, `?tab=scripts`). */
const SCRIPTS_TAB_PATH = "/import?tab=scripts";

const CONFLICT_LABELS: Record<ImportConflict, MessageKey> = {
  rename: "import.conflictRename",
  new_version: "import.conflictNewVersion",
  fail: "import.conflictFail",
};

const CONFLICT_HINTS: Record<ImportConflict, MessageKey> = {
  rename: "import.conflictRenameHint",
  new_version: "import.conflictNewVersionHint",
  fail: "import.conflictFailHint",
};

const PUBLISH_HINTS: Record<PublishChoice, MessageKey> = {
  auto: "import.publishAutoHint",
  yes: "import.publishYesHint",
  no: "import.publishNoHint",
};

const PUBLISH_LABELS: Record<PublishChoice, MessageKey> = {
  auto: "import.publishAuto",
  yes: "import.publishYes",
  no: "import.publishNo",
};

const PROBLEM_LABELS: Record<UploadProblem, MessageKey> = {
  type: "import.problemType",
  empty: "import.problemEmpty",
  tooLarge: "import.problemTooLarge",
  scriptTooLarge: "import.problemScriptTooLarge",
};

const NAME_ISSUE_LABELS: Record<ScriptNameIssue, MessageKey> = {
  empty: "import.scriptNameEmpty",
  path: "import.scriptNamePath",
  length: "import.scriptNameLength",
  reserved: "import.scriptNameReserved",
};

const ZIP_ERROR_LABELS: Record<UnpackErrorCode, MessageKey> = {
  notZip: "import.zipErrorCorrupt",
  corrupt: "import.zipErrorCorrupt",
  tooManyEntries: "import.zipErrorTooManyEntries",
  encrypted: "import.zipErrorEncrypted",
  zip64: "import.zipErrorZip64",
  method: "import.zipErrorMethod",
  tooLarge: "import.zipErrorTooLarge",
  unsupported: "import.zipErrorUnsupported",
  nestedBundle: "import.zipErrorNestedBundle",
};

const KIND_LABELS: Record<UploadKind, MessageKey | null> = {
  css: null,
  bundle: "import.kindBundle",
  script: "import.kindScript",
  unsupported: null,
};

let nextResultId = 1;

/** Bestanden die de browser uit een gewone zip haalde (voor de standaardkeuzes). */
const unpackedFiles = new WeakSet<File>();

/** Zoveel bestaande thema's bekijken we voor de standaardkeuzes (één pagina, de API-limiet). */
const KNOWN_THEMES_LIMIT = 200;

/** Slugs van de bestaande thema's, of `null` zolang de lijst er niet is. */
function slugsOf(page: ThemePage | undefined): ReadonlySet<string> | null {
  return page ? new Set(page.items.map((theme) => theme.slug)) : null;
}

/**
 * React-sleutel per `File`: twee bestanden uit één zip kunnen dezelfde naam, grootte en datum
 * hebben (`licht/thema.css` en `donker/thema.css`).
 */
const fileIds = new WeakMap<File, number>();
let nextFileId = 1;
function fileId(file: File): number {
  let id = fileIds.get(file);
  if (id === undefined) {
    id = nextFileId++;
    fileIds.set(file, id);
  }
  return id;
}

/**
 * Tab "Uploaden": `.css`, `.cssthema.zip` of `.js` kiezen of slepen. Thema-bestanden gaan naar
 * de thema-import (met de keuze bij een bestaande slug en of er gepubliceerd wordt); een `.js`
 * gaat naar `POST /scripts` en vraagt bij een bestaande naam of hij vervangen mag worden. Een
 * andere `.zip` zonder `manifest.json` wordt in de browser uitgepakt en vervangen door zijn
 * `.css`- en `.js`-bestanden. Elk bestand krijgt een eigen resultaat (nieuw thema of script,
 * nieuwe versie, vervangen of fout).
 */
export function UploadPanel() {
  const i18n = useI18n();
  const { t, tc, locale } = i18n;
  const inputRef = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const resultsRef = useRef<HTMLElement>(null);
  const nameId = useId();
  const [files, setFiles] = useState<File[]>([]);
  /** Zips die nog uitgepakt worden; de ref is voor de afhandeling na het `await`. */
  const [reading, setReading] = useState<ReadonlySet<File>>(() => new Set());
  const readingRef = useRef(new Set<File>());
  // Weg van de tab of pagina: een zip die nog uitgepakt wordt, toont daarna niets meer.
  useEffect(() => {
    const pending = readingRef.current;
    return () => pending.clear();
  }, []);
  const [dragging, setDragging] = useState(false);
  // `null` = de standaard voor deze bestanden (`uploadDefaults`); anders de eigen keuze.
  const [conflictChoice, setConflict] = useState<ImportConflict | null>(null);
  const [publishChoice, setPublish] = useState<PublishChoice | null>(null);
  const [name, setName] = useState("");
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<UploadResult[]>([]);
  const { mutateAsync } = useImportTheme();
  const { upload: uploadScript, dialog: conflictDialog } = useScriptUpload();

  const hasCss = files.some((file) => uploadKind(file.name) === "css");
  const known = useThemes({ limit: KNOWN_THEMES_LIMIT }, { enabled: hasCss });
  const slugs = useMemo(() => slugsOf(known.data), [known.data]);
  const defaultsWith = (existing: ReadonlySet<string> | null) =>
    uploadDefaults(files, { unpacked: (file) => unpackedFiles.has(file), slugs: existing });
  const defaults = defaultsWith(slugs);
  const conflict = conflictChoice ?? defaults.conflict;
  const publish = publishChoice ?? defaults.publish;
  // De standaard hangt nog af van de bestaande thema's (en er is geen eigen keuze voor beide).
  const defaultsOpen = defaults.pending && (conflictChoice === null || publishChoice === null);
  const awaitingDefaults = defaultsOpen && !known.isError;

  const single = files.length === 1;
  /** Naam voor een script: het naamveld (alleen bij één bestand), anders de bestandsnaam. */
  const targetOf = (file: File) => scriptTarget(file.name, single ? name : undefined);
  const nameIssue = (file: File) =>
    uploadKind(file.name) === "script" ? targetOf(file).issue : null;
  const valid = files.filter(
    (file) => !reading.has(file) && !uploadProblem(file) && !nameIssue(file),
  );
  // Alleen scripts gekozen: de thema-opties (slug, publiceren) doen dan niets.
  const scriptsOnly = files.length > 0 && files.every((file) => uploadKind(file.name) === "script");
  const singleScript = single && scriptsOnly;

  useShellCommand(
    scriptsOnly && valid.length
      ? `cssthema scripts upload ${valid.map((file) => shellWord(file.name)).join(" ")}`
      : "cssthema import --upload",
  );

  const stopReading = (file: File) => {
    readingRef.current.delete(file);
    setReading(new Set(readingRef.current));
  };

  const removeFile = (file: File) => {
    stopReading(file);
    setFiles((current) => current.filter((item) => item !== file));
  };

  const finishUnpack = (zip: File, outcome: Unpacked) => {
    // Intussen uit de lijst gehaald: niets meer doen.
    if (!readingRef.current.has(zip)) return;
    stopReading(zip);
    if (outcome.kind === "keep") return;
    if (outcome.kind === "files") {
      // Alleen tegen de lijst ontdubbelen, niet onderling: bestanden uit verschillende mappen
      // mogen dezelfde naam, grootte en datum hebben.
      for (const item of outcome.files) unpackedFiles.add(item);
      setFiles((current) => {
        const rest = current.filter((item) => item !== zip);
        const known = new Set(rest.map(fileKey));
        return [...rest, ...outcome.files.filter((item) => !known.has(fileKey(item)))];
      });
      const unpacked = tc("import.filesCount", outcome.files.length);
      toast.ok(
        outcome.skipped.length
          ? t("import.zipUnpackedSkipped", {
              file: zip.name,
              files: unpacked,
              skipped: tc("import.filesCount", outcome.skipped.length),
            })
          : t("import.zipUnpacked", { file: zip.name, files: unpacked }),
      );
      return;
    }
    setFiles((current) => current.filter((item) => item !== zip));
    if (outcome.kind === "empty") {
      toast.err(t("import.zipEmpty", { file: zip.name }));
      return;
    }
    const reason = t(ZIP_ERROR_LABELS[outcome.code]);
    toast.err(
      t("import.zipError", {
        file: zip.name,
        reason: outcome.entry ? `${reason} (${outcome.entry})` : reason,
      }),
    );
  };

  const add = (added: FileList | null) => {
    // Eerst kopiëren: de FileList van een <input> is live en wordt leeg zodra we de waarde
    // van het veld wissen (om hetzelfde bestand opnieuw te kunnen kiezen).
    const picked = Array.from(added ?? []);
    if (!picked.length) return;
    // Alleen zips die echt nieuw in de lijst komen, worden uitgepakt (dubbels vallen weg).
    const known = new Set(files.map(fileKey));
    const zips = picked.filter((file) => {
      if (known.has(fileKey(file))) return false;
      known.add(fileKey(file));
      return needsUnpacking(file.name) && !uploadProblem(file);
    });
    setFiles((current) => mergeFiles(current, picked));
    if (!zips.length) return;
    for (const zip of zips) readingRef.current.add(zip);
    setReading(new Set(readingRef.current));
    for (const zip of zips) {
      void unpackUpload(zip).then((outcome) => finishUnpack(zip, outcome));
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!running) add(event.dataTransfer.files);
  };

  /**
   * De keuzes voor deze ronde. Is de lijst met thema's er nog niet, dan eerst die afwachten:
   * met de gewone standaard werd een bestaand thema stil een kopie `alg-kern-2` als draft.
   */
  const choicesForRun = async () => {
    if (!awaitingDefaults) return { conflict, publish };
    const { data } = await known.refetch({ cancelRefetch: false });
    const settled = defaultsWith(slugsOf(data));
    return {
      conflict: conflictChoice ?? settled.conflict,
      publish: publishChoice ?? settled.publish,
    };
  };

  const importTheme = async (
    file: File,
    customName: string | undefined,
    choice: { conflict: ImportConflict; publish: PublishChoice },
  ) => {
    try {
      const { data, created, outcome } = await mutateAsync({
        file,
        filename: file.name,
        onConflict: choice.conflict,
        publish: publishParam(choice.publish),
        name: customName,
      });
      return {
        id: nextResultId++,
        file: file.name,
        kind: "theme",
        theme: data,
        created,
        outcome,
      } as const;
    } catch (error) {
      return {
        id: nextResultId++,
        file: file.name,
        kind: "failed",
        message: errorText(error, i18n),
        issues: lintIssuesOf(error),
      } as const;
    }
  };

  const sendScript = async (file: File, customName: string | undefined): Promise<UploadResult> => {
    const base = { id: nextResultId++, file: file.name };
    // Eerst de syntax: een fout script legt in de bundel van een host ook de andere stil.
    const syntax = checkScriptSyntax(await file.text());
    if (syntax.ok === false) {
      return {
        ...base,
        kind: "failed",
        message: t("common.scriptSyntaxError", { message: syntax.message }),
        issues: [],
      };
    }
    const outcome = await uploadScript(file, { name: customName });
    if (outcome.status === "ok") {
      return { ...base, kind: "script", script: outcome.script, created: outcome.created };
    }
    if (outcome.status === "kept") return { ...base, kind: "kept", name: outcome.name };
    return {
      ...base,
      kind: "failed",
      message: errorText(outcome.error, i18n, SCRIPT_ERROR_KEYS),
      issues: [],
    };
  };

  const run = async () => {
    if (!valid.length || running || reading.size) return;
    setRunning(true);
    const choice = await choicesForRun();
    const batch: UploadResult[] = [];
    const done = new Set<File>();
    const customName = single && name.trim() ? name.trim() : undefined;
    for (const file of valid) {
      const result =
        uploadKind(file.name) === "script"
          ? await sendScript(file, customName)
          : await importTheme(file, customName, choice);
      batch.push(result);
      if (result.kind === "theme" || result.kind === "script") done.add(file);
    }
    setRunning(false);
    setResults((previous) => [...batch, ...previous]);
    setFiles((current) => current.filter((file) => !done.has(file)));
    if (done.size === files.length) setName("");
    // Na de vervangvraag kan de focus op <body> staan (de knop was uit): naar de resultaten.
    requestAnimationFrame(() => {
      if (!document.activeElement || document.activeElement === document.body) {
        resultsRef.current?.focus();
      }
    });

    const themes = batch.filter(
      (result) => result.kind === "theme" && result.outcome !== "unchanged",
    ) as Extract<UploadResult, { kind: "theme" }>[];
    const unchanged = batch.filter(
      (result) => result.kind === "theme" && result.outcome === "unchanged",
    ).length;
    const scripts = batch.filter((result) => result.kind === "script");
    const failed = batch.filter((result) => result.kind === "failed").length;
    const kept = batch.filter((result) => result.kind === "kept").length;
    const live = scripts.length > 0 || themes.some((result) => result.theme.published_version);
    if (live && submitRef.current) fx.publish(submitRef.current);

    // Tellen per soort die in deze ronde zat ("0 scripts", niet "0 thema's", als er alleen
    // scripts waren).
    const sentScripts = valid.some((file) => uploadKind(file.name) === "script");
    const sentThemes = valid.some((file) => isThemeFile(file.name));
    const parts = [
      sentThemes ? tc("import.themesCount", themes.length) : null,
      sentScripts ? tc("import.scriptsCount", scripts.length) : null,
    ].filter((part): part is string => part !== null);
    const imported = parts.join(", ");
    const [onlyScript] = scripts;
    // Gelijk aan de laatste versie: niets veranderd, apart vermeld (review FEAT-9).
    const note = unchanged ? ` ${tc("common.uploadUnchanged", unchanged)}` : "";
    if (failed) {
      toast.mid(
        t("import.uploadDone", { imported, failed: tc("import.filesCount", failed) }) + note,
      );
    } else if (onlyScript && batch.length === 1) {
      toast.ok(
        onlyScript.created
          ? t("import.scriptLive", { file: onlyScript.script.filename, url: onlyScript.script.url })
          : t("import.scriptReplaced", { file: onlyScript.script.filename }),
      );
    } else if (themes.length || scripts.length) {
      toast.ok(t("import.uploadDoneAll", { imported }) + note);
    } else if (unchanged) {
      toast(tc("common.uploadNothingChanged", unchanged));
    } else if (kept) {
      toast(t("import.uploadNothing"));
    }
  };

  return (
    <div>
      <p className="mt-0 mb-3 max-w-[80ch] text-[12.5px] leading-[1.6] text-muted">
        {t("import.uploadIntro")}
      </p>

      <div
        data-dropzone=""
        data-dragging={dragging || undefined}
        onDragOver={(event) => {
          event.preventDefault();
          if (!running) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed px-4 py-7 text-center",
          "transition-colors",
          dragging ? "border-white/60 bg-white/10" : "border-white/20 bg-white/3",
        )}
      >
        <span aria-hidden className="text-[26px] leading-none">
          ⬆️
        </span>
        <p className="m-0 text-[13px] text-fg">{t("import.dropHint")}</p>
        <Button
          variant="alt"
          size="sm"
          onClick={() => inputRef.current?.click()}
          disabled={running}
        >
          {t("import.chooseFiles")}
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT}
          hidden
          data-testid="upload-input"
          onChange={(event) => {
            add(event.target.files);
            event.target.value = "";
          }}
        />
        <p className="m-0 text-[11.5px] text-dim">{t("import.dropLimits")}</p>
      </div>

      {files.length > 0 && (
        <ul
          aria-label={t("import.selectedFiles")}
          className="m-0 mt-3 flex list-none flex-col gap-1.5 p-0"
        >
          {files.map((file) => {
            const problem = uploadProblem(file);
            const kind = uploadKind(file.name);
            const unpacking = reading.has(file);
            const kindLabel = unpacking ? "import.kindZip" : KIND_LABELS[kind];
            const target = kind === "script" && !problem ? targetOf(file) : null;
            return (
              <li
                key={fileId(file)}
                data-upload-file={file.name}
                className={cn(
                  "flex flex-wrap items-center gap-2 rounded-lg border border-white/8 border-l-[3px] bg-white/5 px-3 py-2 text-[12.5px]",
                  problem || target?.issue ? "border-l-err" : "border-l-muted/60",
                )}
              >
                <Code className="min-w-0 break-all">{file.name}</Code>
                <Tag>{kindLabel ? t(kindLabel) : kind === "css" ? "CSS" : "?"}</Tag>
                <span className="text-[11.5px] text-dim">{formatBytes(file.size, locale)}</span>
                {unpacking && (
                  <span role="status" className="text-[11.5px] text-dim">
                    {t("import.unpacking")}
                  </span>
                )}
                {target && !target.issue && (
                  <span className="min-w-0 text-[11.5px] break-all text-dim">
                    → /{target.name}
                    {SCRIPT_SUFFIX}
                  </span>
                )}
                {target?.issue && <Tag tone="err">{t(NAME_ISSUE_LABELS[target.issue])}</Tag>}
                {problem && <Tag tone="err">{t(PROBLEM_LABELS[problem])}</Tag>}
                <Button
                  variant="mini"
                  size="icon"
                  tone="danger"
                  className="ml-auto size-6 text-[11px]"
                  aria-label={t("import.removeFile", { name: file.name })}
                  title={t("import.removeFile", { name: file.name })}
                  onClick={() => removeFile(file)}
                  disabled={running}
                >
                  ✕
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="grid gap-x-4 sm:grid-cols-3">
        {scriptsOnly ? (
          <p
            data-script-options=""
            className="m-0 mt-3.5 self-start rounded-[10px] border border-line bg-white/3 px-3.5 py-3 text-[12px] leading-[1.6] text-muted sm:col-span-2"
          >
            {t("import.scriptOptions")}
          </p>
        ) : (
          <>
            {defaultsOpen && (
              <p
                role="status"
                data-upload-defaults={awaitingDefaults ? "loading" : "unknown"}
                className="m-0 mt-3.5 rounded-[10px] border border-line bg-white/3 px-3.5 py-2.5 text-[12px] leading-[1.6] text-muted sm:col-span-3"
              >
                {awaitingDefaults
                  ? t("common.uploadDefaultsLoading")
                  : t("common.uploadDefaultsUnknown")}
              </p>
            )}
            {defaults.reason && (conflictChoice === null || publishChoice === null) && (
              <p
                data-upload-defaults={defaults.reason}
                className="m-0 mt-3.5 rounded-[10px] border border-line bg-white/3 px-3.5 py-2.5 text-[12px] leading-[1.6] text-muted sm:col-span-3"
              >
                {defaults.reason === "zip"
                  ? t("common.uploadDefaultsZip")
                  : tc("common.uploadDefaultsExisting", defaults.existing)}
              </p>
            )}
            <Field label={t("import.fieldConflict")} hint={t(CONFLICT_HINTS[conflict])}>
              <Select
                value={conflict}
                onChange={(event) => setConflict(event.target.value as ImportConflict)}
                disabled={running}
              >
                {CONFLICT_CHOICES.map((choice) => (
                  <option key={choice} value={choice}>
                    {t(CONFLICT_LABELS[choice])}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("import.fieldPublish")} hint={t(PUBLISH_HINTS[publish])}>
              <Select
                value={publish}
                onChange={(event) => setPublish(event.target.value as PublishChoice)}
                disabled={running}
              >
                {(Object.keys(PUBLISH_LABELS) as PublishChoice[]).map((choice) => (
                  <option key={choice} value={choice}>
                    {t(PUBLISH_LABELS[choice])}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        )}
        <Field
          id={nameId}
          label={t("import.fieldName")}
          hint={
            !single
              ? t("import.nameOnlySingle")
              : singleScript
                ? t("import.nameHintScript")
                : t("import.nameHint")
          }
        >
          <Input
            value={single ? name : ""}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
            disabled={running || !single}
            autoComplete="off"
          />
        </Field>
      </div>

      <div className="mt-4">
        <Button
          ref={submitRef}
          onClick={() => void run()}
          disabled={!valid.length || running || reading.size > 0}
          aria-busy={running || reading.size > 0 || undefined}
        >
          <span aria-hidden>⬆️</span>
          {running
            ? t("import.uploading")
            : scriptsOnly
              ? tc("import.uploadScripts", valid.length)
              : tc("import.uploadSelected", valid.length)}
        </Button>
      </div>

      {results.length > 0 && (
        <section
          ref={resultsRef}
          tabIndex={-1}
          aria-label={t("import.result")}
          className="mt-5 outline-none"
        >
          <Category title={t("import.result")} count={results.length} className="mb-0">
            {results.map((result) => (
              <UploadResultRow key={result.id} result={result} />
            ))}
            <div className="mt-1 flex justify-end">
              <Button variant="mini" onClick={() => setResults([])} disabled={running}>
                {t("import.resultClear")}
              </Button>
            </div>
          </Category>
        </section>
      )}

      {conflictDialog}
    </div>
  );
}

function UploadResultRow({ result }: { result: UploadResult }) {
  const { t } = useI18n();
  switch (result.kind) {
    case "theme":
      return (
        <ItemRow
          data-upload-result={result.file}
          severity={result.outcome === "unchanged" ? "default" : "ok"}
          label={
            result.outcome === "unchanged"
              ? t("common.uploadResultUnchanged")
              : result.created
                ? t("import.resultCreated")
                : t("import.resultNewVersion")
          }
          title={result.theme.name}
          tags={<ThemeStatusTags theme={result.theme} />}
          meta={
            <>
              <Code>{result.file}</Code> → <Code>/{result.theme.slug}.css</Code>
            </>
          }
          actions={
            <ButtonLink
              variant="mini"
              to={editorPath(result.theme.id)}
              aria-label={t("themes.openNamed", { name: result.theme.name })}
            >
              ✎ {t("themes.actionOpen")}
            </ButtonLink>
          }
        >
          {result.outcome === "unchanged" ? t("common.uploadResultUnchangedText") : null}
        </ItemRow>
      );
    case "script":
      return (
        <ItemRow
          data-upload-result={result.file}
          severity="ok"
          label={
            result.created ? t("import.resultScriptCreated") : t("import.resultScriptReplaced")
          }
          title={result.script.filename}
          tags={<Tag tone="ok">{t("import.scriptLiveTag")}</Tag>}
          meta={
            <>
              <Code>{result.file}</Code> → <Code>{result.script.url}</Code>
            </>
          }
          actions={
            <>
              <Button
                variant="mini"
                onClick={() => void copyScriptUrl(result.script.url)}
                aria-label={t("import.copyUrlNamed", { name: result.script.filename })}
              >
                ⧉ {t("import.copyUrl")}
              </Button>
              <ButtonLink variant="mini" to={SCRIPTS_TAB_PATH}>
                📜 {t("import.openScripts")}
              </ButtonLink>
            </>
          }
        />
      );
    case "kept":
      return (
        <ItemRow
          data-upload-result={result.file}
          severity="mid"
          label={t("import.resultScriptKept")}
          title={result.file}
          actions={
            <ButtonLink variant="mini" to={SCRIPTS_TAB_PATH}>
              📜 {t("import.openScripts")}
            </ButtonLink>
          }
        >
          {t("import.resultScriptKeptText", { url: `/${result.name}${SCRIPT_SUFFIX}` })}
        </ItemRow>
      );
    case "failed":
      return (
        <ItemRow
          data-upload-result={result.file}
          severity="err"
          label={t("import.resultFailed")}
          title={result.file}
        >
          {result.message}
          <LintIssueList issues={result.issues} />
        </ItemRow>
      );
  }
}
