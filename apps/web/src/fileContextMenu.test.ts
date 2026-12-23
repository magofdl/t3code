import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import { useFileContextMenu } from "./fileContextMenu";
import type { RemoteOpenResolution } from "./remoteOpen";

const state = vi.hoisted(() => ({
  remoteOpen: { state: { mode: "local-exec" }, isResolved: true } as RemoteOpenResolution,
  openInEditor: vi.fn(async () => ({ _tag: "Success" })),
  openRemoteEditorUrl: vi.fn(async (_url: string) => true),
  chooseApplication: false,
  defaultApplication: vi.fn(
    async (_environmentId: string, _path: string): Promise<string | null> => null,
  ),
}));

vi.mock("@effect/atom-react", () => ({
  useAtomValue: () => ({
    availableEditors: ["cursor", "file-manager"],
    shellRevealInFileManager: true,
    shellRevealInFileManagerKind: "xdg-open",
    environment: {
      platform: { os: state.chooseApplication ? "darwin" : "linux" },
      capabilities: { shellChooseApplication: state.chooseApplication },
    },
  }),
}));
vi.mock(import("./fileApplications"), async (original) => ({
  ...(await original()),
  useDefaultFileApplication: () => state.defaultApplication,
}));
vi.mock("gt-react", async (importOriginal) => {
  const gt = await importOriginal<typeof import("gt-react")>();
  return { ...gt, useMessages: () => gt.mFallback };
});
vi.mock(import("./state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
}));
vi.mock("./editorMenuIcons", () => ({ useEditorMenuIcons: () => new Map() }));
vi.mock("./state/use-atom-command", () => ({ useAtomCommand: () => state.openInEditor }));
vi.mock(import("./remoteOpen"), async (original) => ({
  ...(await original()),
  useRemoteOpenResolution: () => state.remoteOpen,
  useRemoteCapableEditors: () => ["vscode"],
  openRemoteEditorUrl: state.openRemoteEditorUrl,
}));

const BASE_TARGET = {
  environmentId: EnvironmentId.make("environment-local"),
  filePath: "src/index.ts",
  workspaceRoot: "/workspace/project",
};

describe("useFileContextMenu", () => {
  it.each<[string, RemoteOpenResolution]>([
    ["remote-unavailable", { state: { mode: "remote-unavailable" }, isResolved: true }],
    ["unresolved", { state: { mode: "local-exec" }, isResolved: false }],
  ])("offers no open actions when remote open is %s", async (_mode, resolution) => {
    state.remoteOpen = resolution;
    state.openInEditor.mockClear();
    const menu = useFileContextMenu(BASE_TARGET.environmentId);

    expect(await menu.buildItems(BASE_TARGET)).toEqual([]);
    await menu.activate("open", BASE_TARGET);
    await menu.activate("editor:vscode", BASE_TARGET);
    expect(state.openInEditor).not.toHaveBeenCalled();
  });

  it("opens files over SSH remote links instead of on the server host", async () => {
    state.remoteOpen = {
      state: { mode: "remote-links", host: { kind: "ssh-alias", host: "box", username: "me" } },
      isResolved: true,
    };
    state.openInEditor.mockClear();
    state.openRemoteEditorUrl.mockClear();
    const menu = useFileContextMenu(BASE_TARGET.environmentId);

    expect(await menu.buildItems(BASE_TARGET)).toEqual([
      {
        id: "open-with",
        label: "Open with",
        children: [{ id: "editor:vscode", label: "VS Code" }],
      },
    ]);
    await menu.activate("open", BASE_TARGET);
    await menu.activate("editor:vscode", BASE_TARGET);
    await menu.activate("editor:vscode", { ...BASE_TARGET, filePath: "src", isDirectory: true });
    expect(state.openInEditor).not.toHaveBeenCalled();
    expect(state.openRemoteEditorUrl.mock.calls).toEqual([
      ["vscode://vscode-remote/ssh-remote+me%40box/workspace/project/src/index.ts:1:1"],
      ["vscode://vscode-remote/ssh-remote+me%40box/workspace/project/src?windowId=_blank"],
    ]);
  });

  it("opens files on the server host when remote open is local-exec", async () => {
    state.remoteOpen = { state: { mode: "local-exec" }, isResolved: true };
    state.openInEditor.mockClear();
    const menu = useFileContextMenu(BASE_TARGET.environmentId);

    expect((await menu.buildItems(BASE_TARGET)).map((item) => item.id)).toEqual([
      "open",
      "reveal-in-folder",
      "open-with",
    ]);
    await menu.activate("open", BASE_TARGET);
    await menu.activate("editor:cursor", { ...BASE_TARGET, filePath: "report.txt:12" });
    expect(state.openInEditor.mock.calls).toEqual([
      [
        {
          environmentId: BASE_TARGET.environmentId,
          input: { cwd: "/workspace/project/src/index.ts", editor: "file-manager", position: {} },
        },
      ],
      [
        {
          environmentId: BASE_TARGET.environmentId,
          input: { cwd: "/workspace/project/report.txt:12", editor: "cursor", position: {} },
        },
      ],
    ]);
  });

  describe("when the host can choose an application", () => {
    const open = (cwd: string, fileApplication?: "default" | "choose") => [
      {
        environmentId: BASE_TARGET.environmentId,
        input: {
          cwd,
          editor: "file-manager",
          position: {},
          ...(fileApplication === undefined ? {} : { fileApplication }),
        },
      },
    ];

    function setup(defaultApplication: string | null) {
      state.remoteOpen = { state: { mode: "local-exec" }, isResolved: true };
      state.chooseApplication = true;
      state.openInEditor.mockClear();
      state.defaultApplication.mockReset();
      state.defaultApplication.mockResolvedValue(defaultApplication);
      return useFileContextMenu(BASE_TARGET.environmentId);
    }

    it("offers a document's own app instead of code editors", async () => {
      const menu = setup("Preview");
      const target = { ...BASE_TARGET, filePath: "docs/Report.pdf" };

      expect((await menu.buildItems(target)).find((item) => item.id === "open-with")).toEqual({
        id: "open-with",
        label: "Open with",
        children: [
          { id: "default-application", label: "Preview" },
          { id: "choose-application", label: "Choose application…", separatorBefore: true },
        ],
      });
      expect(state.defaultApplication).toHaveBeenCalledWith(
        BASE_TARGET.environmentId,
        "/workspace/project/docs/Report.pdf",
      );
      await menu.activate("open", target);
      await menu.activate("default-application", target);
      await menu.activate("choose-application", target);
      expect(state.openInEditor.mock.calls).toEqual([
        open("/workspace/project/docs/Report.pdf", "default"),
        open("/workspace/project/docs/Report.pdf", "default"),
        open("/workspace/project/docs/Report.pdf", "choose"),
      ]);
    });

    it("keeps editors for text files and still offers the picker when the lookup fails", async () => {
      const menu = setup(null);

      expect(
        (await menu.buildItems(BASE_TARGET)).find((item) => item.id === "open-with")?.children,
      ).toEqual([
        { id: "editor:cursor", label: "Cursor" },
        { id: "choose-application", label: "Choose application…", separatorBefore: true },
      ]);
      await menu.activate("editor:cursor", BASE_TARGET);
      expect(state.openInEditor.mock.calls).toEqual([
        [
          {
            environmentId: BASE_TARGET.environmentId,
            input: { cwd: "/workspace/project/src/index.ts", editor: "cursor", position: {} },
          },
        ],
      ]);
    });

    it("leaves folders on the plain file manager", async () => {
      const menu = setup("Preview");
      const folder = { ...BASE_TARGET, filePath: "docs", isDirectory: true };

      expect(
        (await menu.buildItems(folder)).find((item) => item.id === "open-with")?.children,
      ).toEqual([{ id: "editor:cursor", label: "Cursor" }]);
      expect(state.defaultApplication).not.toHaveBeenCalled();
      await menu.activate("choose-application", folder);
      await menu.activate("default-application", folder);
      await menu.activate("open", folder);
      expect(state.openInEditor.mock.calls).toEqual([open("/workspace/project/docs")]);
    });
  });
});
