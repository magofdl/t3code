import {
  AuthOrchestrationOperateScope,
  EnvironmentId,
  ProjectId,
  ThreadId,
  type AuthEnvironmentScope,
  type EditorId,
  type ThreadPullRequestLink,
} from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { act, render } from "../../test/render";
import { useRightPanelStore } from "../rightPanelStore";

const state = vi.hoisted(() => ({
  allowed: true,
  local: true,
  listeners: new Set<() => void>(),
  openEditor: vi.fn(),
  defaultApp: vi.fn(),
  link: vi.fn(),
  unlink: vi.fn(),
  search: vi.fn(),
  choose: vi.fn(),
  openFile: vi.fn(),
  openExternal: vi.fn(),
  copy: vi.fn(),
  download: vi.fn(),
  pullRequests: [] as ThreadPullRequestLink[],
}));

vi.mock(import("../state/use-atom-query-runner"), async (original) => ({
  ...(await original()),
  useAtomQueryRunner: (() => state.search) as never,
}));
vi.mock(import("../state/use-atom-command"), async (original) => {
  const { threadEnvironment } = await import("../state/threads");
  const { shellEnvironment } = await import("../state/shell");
  return {
    ...(await original()),
    useAtomCommand: ((command: unknown) =>
      command === shellEnvironment.defaultFileApplication
        ? state.defaultApp
        : command === threadEnvironment.linkPullRequest
          ? state.link
          : command === threadEnvironment.unlinkPullRequest
            ? state.unlink
            : state.openEditor) as never,
  };
});
vi.mock(import("../state/session"), async (original) => {
  const { useSyncExternalStore } = await import("react");
  const readEnvironmentScope = (id: EnvironmentId | null, scope: AuthEnvironmentScope) =>
    id !== null &&
    (scope !== AuthOrchestrationOperateScope || id !== threadRef.environmentId || state.allowed);
  return {
    ...(await original()),
    readEnvironmentScope,
    useEnvironmentScope: (id: EnvironmentId | null, scope: AuthEnvironmentScope) =>
      useSyncExternalStore(
        (listener) => {
          state.listeners.add(listener);
          return () => state.listeners.delete(listener);
        },
        () => readEnvironmentScope(id, scope),
      ),
  };
});
vi.mock(import("../state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const config = Atom.make(() => serverConfig);
  return {
    ...actual,
    serverEnvironment: { ...actual.serverEnvironment, configValueAtom: (() => config) as never },
    environmentServerConfigsAtom: Atom.make(
      () => new Map([[threadRef.environmentId, serverConfig]]),
    ) as never,
  };
});
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  readThreadShell: (() => ({ pullRequests: state.pullRequests })) as never,
  useProjects: (() => [{ id: projectId, environmentId: threadRef.environmentId }]) as never,
}));
vi.mock(import("../remoteOpen"), async (original) => ({
  ...(await original()),
  useRemoteOpenResolution: () =>
    ({
      state: { mode: state.local ? "local-exec" : "remote-unavailable" },
      isResolved: true,
    }) as never,
}));
vi.mock(import("../hooks/useLocalStorage"), async (original) => ({
  ...(await original()),
  useLocalStorage: (() => ["vscode", vi.fn()]) as never,
  getLocalStorageItem: (() => "vscode") as never,
}));
vi.mock(import("../localApi"), async (original) => ({
  ...(await original()),
  readLocalApi: () =>
    ({
      contextMenu: { show: state.choose },
      shell: { openExternal: state.openExternal },
    }) as never,
}));
vi.mock(import("../hooks/useFileMetadata"), async (original) => ({
  ...(await original()),
  useFileMetadata: ((_id: unknown, path: string) =>
    path.includes("user.ts")
      ? null
      : { kind: path.includes("src") ? "directory" : "file" }) as never,
}));
vi.mock(import("./files/useFileDownload"), () => ({ useFileDownload: () => state.download }));
vi.mock(import("../env"), async (original) => ({ ...(await original()), isElectron: true }));
// Desktop can forward this environment's ports: it runs on another machine.
vi.mock(import("../state/portForwards"), async (original) => ({
  ...(await original()),
  canForwardPorts: () => true,
  useForwardLocality: () => "remote" as const,
  usePortForwards: () => [],
  forwardPort: (async (environmentId: string, remotePort: number) => ({
    environmentId,
    remotePort,
    localPort: 45000,
  })) as never,
}));
vi.mock(import("../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironment: (() => ({
    connection: { phase: "connected" },
    entry: { target: { _tag: "BearerConnectionTarget", connectionId: "saved:remote" } },
    serverConfig: null,
  })) as never,
}));
vi.mock(import("@t3tools/client-runtime/change-request-links"), async (original) => ({
  ...(await original()),
  resolvePullRequestPreviewTarget: () => null,
  findProjectForChangeRequest: ((projects: readonly { id: ProjectId }[]) => projects[0]) as never,
}));

import ChatMarkdown from "./ChatMarkdown";

const threadRef = {
  environmentId: EnvironmentId.make("selected"),
  threadId: ThreadId.make("thread"),
};
const projectId = ProjectId.make("project");
const linkedPullRequest: ThreadPullRequestLink = {
  host: "github.com",
  repository: "example/repo",
  number: 42,
  url: "https://github.com/example/repo/pull/42",
  source: "manual",
  linkedAt: "2026-09-08T00:00:00.000Z",
  snapshot: null,
  stack: null,
};
const serverConfig = {
  availableEditors: ["vscode", "file-manager"] as readonly EditorId[],
  shellRevealInFileManager: true,
  shellRevealInFileManagerKind: "xdg-open",
  environment: { platform: { os: "darwin" }, capabilities: { shellChooseApplication: true } },
};

function setup() {
  using stack = new DisposableStack();
  state.allowed = true;
  state.local = true;
  state.listeners.clear();
  state.pullRequests = [];
  state.defaultApp.mockReset().mockResolvedValue(AsyncResult.success(null));
  state.openEditor.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.link.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.unlink.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.search.mockReset().mockResolvedValue(AsyncResult.success({ entries: [] }));
  state.choose.mockReset().mockResolvedValue(null);
  state.openFile.mockReset();
  state.openExternal.mockReset().mockResolvedValue(undefined);
  state.copy.mockReset().mockResolvedValue(undefined);
  state.download.mockReset();
  const { openFile } = useRightPanelStore.getState();
  useRightPanelStore.setState({ openFile: state.openFile });
  stack.defer(() => useRightPanelStore.setState({ openFile }));
  stack.use(vi.spyOn(navigator.clipboard, "writeText").mockImplementation(state.copy));
  stack.use(
    vi.spyOn(navigator.clipboard, "write").mockImplementation(async (items) => {
      const item = items[0]!;
      await state.copy(await (await item.getType("text/plain")).text());
    }),
  );
  return stack.move();
}

async function renderMarkdown(text: string) {
  const screen = await render(<ChatMarkdown cwd="/work" threadRef={threadRef} text={text} />);
  const anchor = () => screen.container.querySelector("a")!;
  return Object.assign(screen, {
    anchor,
    openContextMenu: (target = anchor()) =>
      act(async () => {
        target.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: 10,
            clientY: 10,
          }),
        );
      }),
  });
}

function offeredActions() {
  return state.choose.mock.lastCall![0].map((item: { id: string }) => item.id);
}

async function setAllowed(allowed: boolean) {
  await act(async () => {
    state.allowed = allowed;
    for (const listener of state.listeners) listener();
  });
}

it("removes host actions after revocation while keeping file preview and copying", async () => {
  using _setup = setup();
  await using screen = await renderMarkdown("[Readme](docs/readme.md)");
  await screen.openContextMenu();
  expect(offeredActions()).toEqual([
    "open-file",
    "open",
    "open-with",
    "reveal",
    "download",
    "copy-relative",
    "copy-full",
  ]);
  await setAllowed(false);
  state.choose.mockResolvedValue("download");
  await screen.openContextMenu();
  expect(offeredActions()).toEqual(["download", "copy-relative", "copy-full"]);
  expect(state.download).toHaveBeenCalledWith("/work", expect.any(Promise));
  await expect(state.download.mock.lastCall![1]).resolves.toBe("/work/docs/readme.md");
  state.choose.mockResolvedValue("copy-full");
  await screen.openContextMenu();
  await vi.waitFor(() => expect(state.copy).toHaveBeenCalledWith("/work/docs/readme.md"));
  await act(async () => screen.anchor().click());
  expect(state.openFile).toHaveBeenCalledWith(threadRef, "docs/readme.md", undefined);
  expect(state.openEditor).not.toHaveBeenCalled();
});

it("keeps the file position for an editor but gives the system the exact file", async () => {
  using _setup = setup();
  await using screen = await renderMarkdown("[Notes](docs/my%20notes.md:12:3)");
  state.choose.mockResolvedValue("choose-application");
  await screen.openContextMenu();
  const submenu = state.choose.mock.lastCall![0].find(
    (item: { id: string }) => item.id === "open-with",
  );
  expect(submenu.children.map((item: { id: string }) => item.id)).toEqual([
    "editor:vscode",
    "choose-application",
  ]);
  const cwd = "/work/docs/my notes.md";
  await vi.waitFor(() =>
    expect(state.openEditor).toHaveBeenCalledExactlyOnceWith({
      environmentId: threadRef.environmentId,
      input: { cwd, editor: "file-manager", position: {}, fileApplication: "choose" },
    }),
  );
  state.choose.mockResolvedValue("editor:vscode");
  await screen.openContextMenu();
  await vi.waitFor(() =>
    expect(state.openEditor).toHaveBeenLastCalledWith({
      environmentId: threadRef.environmentId,
      input: { cwd, editor: "vscode", position: { line: 12, column: 3 }, projectRoot: "/work" },
    }),
  );
});

it.each(["report.pdf", "Notes.md", "README.MARKDOWN", "Budget.xlsx", "report.html"])(
  "opens %s in the default app only on explicit request and rechecks permission",
  async (filename) => {
    using _setup = setup();
    await using screen = await renderMarkdown(`[${filename}](${filename})`);
    await act(async () => screen.anchor().click());
    expect(state.openEditor).not.toHaveBeenCalled();
    expect(state.openFile).toHaveBeenCalledWith(threadRef, filename, undefined);
    const button = screen.getByRole("button", { name: "Open with", exact: true });
    await userEvent.click(button);
    await vi.waitFor(() => expect(state.choose).toHaveBeenCalledOnce());
    expect(state.choose.mock.calls[0]?.[0][0]).toMatchObject({
      id: "default-application",
      label: "Open in default app",
    });
    expect(offeredActions().at(-1)).toBe("choose-application");
    expect(state.openEditor).not.toHaveBeenCalled();
    state.choose.mockResolvedValueOnce("default-application");
    await userEvent.click(button);
    await vi.waitFor(() =>
      expect(state.openEditor).toHaveBeenCalledExactlyOnceWith({
        environmentId: threadRef.environmentId,
        input: {
          cwd: `/work/${filename}`,
          editor: "file-manager",
          position: {},
          fileApplication: "default",
        },
      }),
    );
    state.choose.mockImplementationOnce(async () => {
      state.allowed = false;
      return "default-application";
    });
    await userEvent.click(button);
    await vi.waitFor(() => expect(state.choose).toHaveBeenCalledTimes(3));
    expect(state.openEditor).toHaveBeenCalledTimes(1);
  },
);

it("counts local files per list, including multiple links in a row and nested items", async () => {
  using _setup = setup();
  const five = Array.from({ length: 5 }, (_, i) => `- [doc-${i}.md](doc-${i}.md)`).join("\n");
  await using screen = await renderMarkdown(
    [
      five + "\n- [website](https://example.org/extra.pdf)\n- text only",
      "More files",
      five + " and [six.pdf](six.pdf)",
      "Nested files",
      five + "\n  - [nested.xlsx](nested.xlsx)",
      "[standalone.md](standalone.md)",
    ].join("\n\n"),
  );
  const lists = screen.container.querySelectorAll("ul");
  expect(lists[0]!.querySelectorAll("button")).toHaveLength(5);
  expect(lists[1]!.querySelector("button")).toBeNull();
  expect(lists[2]!.querySelector("button")).toBeNull();
  expect(screen.container.querySelectorAll('button[aria-haspopup="menu"]')).toHaveLength(6);
  expect(state.defaultApp).not.toHaveBeenCalled();
});

it("also keeps dense tables and paragraphs compact without hiding a separate document", async () => {
  using _setup = setup();
  const links = Array.from({ length: 6 }, (_, index) => `[doc-${index}.md](doc-${index}.md)`);
  await using screen = await renderMarkdown(
    [
      links.join(", "),
      "| Files |\n| --- |\n" + links.map((link) => `| ${link} |`).join("\n"),
      "[summary.pdf](summary.pdf)",
    ].join("\n\n"),
  );
  expect(screen.container.querySelectorAll("a")).toHaveLength(13);
  expect(screen.getByRole("button", { name: "Open with", exact: true }).elements()).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Copy table" }).elements()).toHaveLength(1);
  expect(screen.container.querySelector("table button")).toBeNull();
  expect(state.defaultApp).not.toHaveBeenCalled();
});

it.each([6, 10, 20])(
  "keeps preview and external actions independent across %i file links",
  async (count) => {
    using _setup = setup();
    const files = Array.from(
      { length: count },
      (_, index) => `report-${index + 1}.${["md", "html", "pdf", "xlsx"][index % 4]}`,
    );
    const text = files
      .map((name, i) => `${count === 10 ? `${i + 1}.` : "-"} [${name}](${name}), summary`)
      .join("\n");
    await using screen = await renderMarkdown(text);
    const rows = screen.container.querySelectorAll("li");
    expect(rows).toHaveLength(count);
    expect(screen.container.querySelector("li button")).toBeNull();
    for (const [index, row] of rows.entries()) {
      const link = row.querySelector("a")!;
      expect(link.textContent).toContain(files[index]);
      await act(async () => link.click());
      expect(state.openFile).toHaveBeenLastCalledWith(threadRef, files[index], undefined);
    }
    expect(state.defaultApp).not.toHaveBeenCalled();
    expect(state.openEditor).not.toHaveBeenCalled();
    state.defaultApp.mockResolvedValue(AsyncResult.success("Selected app"));
    state.choose.mockResolvedValue("default-application");
    for (const index of [count - 1, 0, Math.floor(count / 2)]) {
      const link = rows[index]!.querySelector("a")!;
      if (index === 0) {
        link.focus();
        await userEvent.keyboard("{Shift>}{F10}{/Shift}");
      } else {
        await screen.openContextMenu(link);
      }
      expect(state.choose.mock.lastCall![2]).toBe(index === 0 ? "keyboard" : "mouse");
      expect(state.choose.mock.lastCall![0]).toContainEqual(
        expect.objectContaining({
          id: "open-with",
          label: "Open with",
          children: expect.arrayContaining([
            expect.objectContaining({ id: "default-application", label: "Selected app" }),
          ]),
        }),
      );
      await vi.waitFor(() =>
        expect(state.openEditor).toHaveBeenLastCalledWith({
          environmentId: threadRef.environmentId,
          input: {
            cwd: `/work/${files[index]}`,
            editor: "file-manager",
            position: {},
            fileApplication: "default",
          },
        }),
      );
    }
    expect(state.openFile).toHaveBeenCalledTimes(count);
    expect(state.defaultApp).toHaveBeenCalledTimes(3);
    expect(state.openEditor).toHaveBeenCalledTimes(3);
  },
);

it("keeps source files and prose links inline without a separate Open button", async () => {
  using _setup = setup();
  await using screen = await renderMarkdown("[main.ts](main.ts) and [read the guide](Notes.md)");
  expect(screen.container.querySelectorAll("a")).toHaveLength(2);
  expect(screen.container.querySelector('button[aria-haspopup="menu"]')).toBeNull();
});

it.each([
  ["report.pdf", "Preview"],
  ["budget.xlsx", "Microsoft Excel"],
  ["README.md", "One Markdown"],
])("offers the host's default app for %s only when opening the menu", async (filename, app) => {
  using _setup = setup();
  state.defaultApp.mockResolvedValue(AsyncResult.success(app));
  await using screen = await renderMarkdown(`[${filename}](${filename})`);
  expect(state.defaultApp).not.toHaveBeenCalled();
  state.choose.mockResolvedValueOnce("default-application");
  await screen.openContextMenu();
  const path = `/work/${filename}`;
  expect(state.defaultApp.mock.lastCall![0]).toEqual({
    environmentId: threadRef.environmentId,
    input: { path },
  });
  const submenu = state.choose.mock.lastCall![0].find(
    (item: { id: string }) => item.id === "open-with",
  );
  expect(submenu.children[0]).toMatchObject({ id: "default-application", label: app });
  const includeEditors = filename === "README.md";
  expect(offeredActions().includes("open")).toBe(includeEditors);
  expect(submenu.children.map((item: { id: string }) => item.id)).toEqual([
    "default-application",
    ...(includeEditors ? ["editor:vscode"] : []),
    "choose-application",
  ]);
  await vi.waitFor(() =>
    expect(state.openEditor).toHaveBeenCalledExactlyOnceWith({
      environmentId: threadRef.environmentId,
      input: { cwd: path, editor: "file-manager", position: {}, fileApplication: "default" },
    }),
  );
});

it("keeps the native picker without suggesting code editors when PDF lookup fails", async () => {
  using _setup = setup();
  state.defaultApp.mockRejectedValueOnce(new Error("lookup timed out"));
  await using screen = await renderMarkdown("[report.pdf](report.pdf)");
  await screen.openContextMenu();
  expect(offeredActions()).not.toContain("open");
  const submenu = state.choose.mock.lastCall![0].find(
    (item: { id: string }) => item.id === "open-with",
  );
  expect(submenu.children).toEqual([expect.objectContaining({ id: "choose-application" })]);
  expect(state.openEditor).not.toHaveBeenCalled();
});

it("keeps local applications off remote documents even with an identical local path", async () => {
  using _setup = setup();
  state.local = false;
  await using screen = await renderMarkdown("[report.pdf](/work/report.pdf)");
  await screen.openContextMenu();
  expect(offeredActions()).toEqual(["download", "copy-relative", "copy-full"]);
  expect(state.defaultApp).not.toHaveBeenCalled();
  expect(screen.container.querySelector('button[aria-haspopup="menu"]')).toBeNull();
});

it("copies a file link path over plain http, which has no async clipboard", async () => {
  using _setup = setup();
  await using screen = await renderMarkdown("[Readme](docs/readme.md)");
  const original = Object.getOwnPropertyDescriptor(Navigator.prototype, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  const copied: string[] = [];
  const execCommand = vi.spyOn(document, "execCommand").mockImplementation(() => {
    copied.push((document.activeElement as HTMLTextAreaElement).value);
    return true;
  });
  try {
    state.choose.mockResolvedValue("copy-full");
    await screen.openContextMenu();
    await vi.waitFor(() => expect(copied).toEqual(["/work/docs/readme.md"]));
    expect(execCommand).toHaveBeenCalledWith("copy");
  } finally {
    execCommand.mockRestore();
    Reflect.deleteProperty(navigator, "clipboard");
    if (original) Object.defineProperty(Navigator.prototype, "clipboard", original);
  }
});

it.each(["link-to-thread"])("rechecks %s after a native context menu returns", async (action) => {
  using _setup = setup();
  state.pullRequests = action === "unlink-from-thread" ? [linkedPullRequest] : [];
  const command = action === "link-to-thread" ? state.link : state.unlink;
  let choose: (action: string) => void = () => {
    throw new Error("Menu not opened");
  };
  state.choose.mockImplementationOnce(
    () =>
      new Promise<string>((resolve) => {
        choose = resolve;
      }),
  );
  await using screen = await renderMarkdown(`[Review](${linkedPullRequest.url})`);
  await screen.openContextMenu();
  expect(offeredActions()).toContain(action);
  await act(async () => {
    state.allowed = false;
    choose(action);
  });
  expect(command).not.toHaveBeenCalled();

  await setAllowed(true);
  state.choose.mockResolvedValue(action);
  await screen.openContextMenu();
  await vi.waitFor(() =>
    expect(command).toHaveBeenCalledExactlyOnceWith({
      environmentId: threadRef.environmentId,
      input: expect.objectContaining({
        threadId: threadRef.threadId,
        repository: "example/repo",
        number: 42,
      }),
    }),
  );
});

it("opens a remote environment's localhost link in the system browser through a forward", async () => {
  using _setup = setup();
  await using screen = await renderMarkdown("[App](http://localhost:3000/docs?x=1#top)");
  // Keeps the test page from following the link; React's handlers run before this.
  const stopNavigation = (event: Event) => event.preventDefault();
  window.addEventListener("click", stopNavigation);
  try {
    await userEvent.click(screen.anchor(), { modifiers: ["ControlOrMeta"] });
  } finally {
    window.removeEventListener("click", stopNavigation);
  }
  await vi.waitFor(() =>
    expect(state.openExternal).toHaveBeenCalledWith("http://localhost:45000/docs?x=1#top"),
  );
  expect(state.openExternal).not.toHaveBeenCalledWith("http://localhost:3000/docs?x=1#top");
});
