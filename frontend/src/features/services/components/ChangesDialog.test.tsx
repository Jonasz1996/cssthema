import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json } from "@/api/testing/fetch-mock";
import { testId } from "@/api/testing/fixtures";
import { createServer, renderPage } from "@/features/themes/testing";
import { ChangesDialog } from "./ChangesDialog";

const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
afterEach(() => {
  URL.createObjectURL = original.create;
  URL.revokeObjectURL = original.revoke;
});

describe("ChangesDialog", () => {
  it("toont het verschil en de klassen, en downloadt het als .diff", async () => {
    const id = testId(7);
    const server = createServer().on("GET", `/api/v1/snapshots/${id}/changes`, () =>
      json({
        snapshot_id: id,
        previous_id: testId(8),
        previous_version: "1.0",
        version: "1.1",
        unified: "--- start-vorige\n+++ start\n-a{color:red}\n+a{color:blue}\n",
        added: 1,
        removed: 1,
        truncated: false,
        classes_added: ["nieuw"],
        classes_removed: [],
      }),
    );
    const created = vi.fn<(blob: Blob) => string>(() => "blob:diff");
    URL.createObjectURL = created;
    URL.revokeObjectURL = vi.fn();
    renderPage(
      <ChangesDialog
        target={{ snapshotId: id, name: "npm.lan", page: "start" }}
        onClose={vi.fn()}
      />,
      { server },
    );
    expect(await screen.findByTestId("changes-classes")).toHaveTextContent(".nieuw");
    fireEvent.click(screen.getByTestId("changes-download"));
    expect(created).toHaveBeenCalledTimes(1);
    expect(await created.mock.calls[0]![0].text()).toContain("+a{color:blue}");
  });
});
