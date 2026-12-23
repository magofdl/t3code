import {
  AuthOrchestrationOperateScope,
  EDITORS,
  type ContextMenuItem,
  type EditorId,
  type EnvironmentId,
} from "@t3tools/contracts";
import { createContext } from "react";
import { documentChipKindForFileName } from "./pierre-icons";
import { readEnvironmentScope } from "./state/session";
import { shellEnvironment } from "./state/shell";
import { useAtomCommand } from "./state/use-atom-command";

export const CompactFileActionsContext = createContext(false);

export type OpenWithAction = "default-application" | "choose-application" | `editor:${EditorId}`;

/** Documents such as PDF or XLSX open in their own app, so code editors are offered only for text. */
export function offersEditorsFor(path: string, canChooseApplication: boolean) {
  return !canChooseApplication || documentChipKindForFileName(path) === undefined;
}

export function openWithMenuItems(input: {
  readonly path: string;
  readonly canChooseApplication: boolean;
  /** The system's app for this file; with no lookup result, the generic label or none. */
  readonly defaultApplication: string | null;
  readonly defaultApplicationFallback?: string | undefined;
  readonly editorIds: readonly EditorId[];
  readonly editorIcons?: ReadonlyMap<EditorId, string>;
  readonly chooseApplicationLabel: string;
}): ContextMenuItem<OpenWithAction>[] {
  const defaultLabel = input.defaultApplication ?? input.defaultApplicationFallback;
  const editors = offersEditorsFor(input.path, input.canChooseApplication)
    ? EDITORS.filter(
        ({ id, label }) =>
          id !== "file-manager" &&
          input.editorIds.includes(id) &&
          label !== input.defaultApplication,
      )
    : [];
  const items: ContextMenuItem<OpenWithAction>[] = [
    ...(defaultLabel === undefined
      ? []
      : [{ id: "default-application" as const, label: defaultLabel }]),
    ...editors.map(({ id, label }) => {
      const iconImage = input.editorIcons?.get(id);
      return {
        id: `editor:${id}` as const,
        label,
        ...(iconImage === undefined ? {} : { iconImage }),
      };
    }),
  ];
  if (input.canChooseApplication) {
    items.push({
      id: "choose-application",
      label: input.chooseApplicationLabel,
      separatorBefore: items.length > 0,
    });
  }
  return items;
}

export function useDefaultFileApplication() {
  const lookup = useAtomCommand(shellEnvironment.defaultFileApplication, { reportFailure: false });
  return async (environmentId: EnvironmentId, path: string) => {
    if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return null;
    const result = await lookup(
      { environmentId, input: { path } },
      { signal: AbortSignal.timeout(1500) },
    ).catch(() => null);
    return result?._tag === "Success" &&
      readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)
      ? result.value
      : null;
  };
}
