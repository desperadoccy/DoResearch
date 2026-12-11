import {
  Action,
  ActionPanel,
  Color,
  Icon,
  Keyboard,
  Widget,
  getPreferenceValues,
  openExtensionPreferences,
  showHUD,
  showToast,
  Toast,
} from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { useEffect } from "react";
import { DoResearchError, ItemSummary, addProgress, markDone, openApp, todayItems } from "../api";

/** How often a visible card checks for changes made in the app. Hidden cards use the manifest's interval. */
const VISIBLE_REFRESH_MS = 60_000;

const KIND: Record<ItemSummary["kind"], { icon: Icon; name: string }> = {
  coding: { icon: Icon.Code, name: "Coding" },
  experiment: { icon: Icon.LineChart, name: "Experiment" },
  writing: { icon: Icon.Pencil, name: "Writing" },
  reading: { icon: Icon.Book, name: "Reading" },
  task: { icon: Icon.CheckList, name: "Task" },
  personal: { icon: Icon.Person, name: "Personal" },
  misc: { icon: Icon.Tray, name: "Misc" },
};

const PRIORITY: Record<ItemSummary["priority"], { color: Color.ColorLike; name?: string }> = {
  high: { color: Color.Red, name: "High priority" },
  medium: { color: Color.Orange, name: "Medium priority" },
  low: { color: Color.Blue, name: "Low priority" },
  none: { color: Color.SecondaryText },
};

const STATUS_COLOR: Partial<Record<ItemSummary["status"], Color.ColorLike>> = {
  in_progress: Color.Blue,
  waiting: Color.Orange,
  blocked: Color.Red,
};

/** Today's date as `YYYY-MM-DD` in local time, the form the API uses for due dates. */
function localDay(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dueAccessory(due: string | null): Widget.Accessory | undefined {
  if (!due) return undefined;
  const today = localDay();
  if (due > today) return undefined; // Due later: on Today because it's flagged or in progress, so no date needed.
  if (due === today) return { icon: { source: Icon.Calendar, tintColor: Color.Orange }, text: "Today", tooltip: due };
  const [, month, day] = due.split("-").map(Number);
  return {
    icon: { source: Icon.Calendar, tintColor: Color.Red },
    text: { value: `${month}/${day}`, color: Color.Red },
    tooltip: `Overdue since ${due}`,
  };
}

function accessories(item: ItemSummary): Widget.Accessory[] {
  const list: Widget.Accessory[] = [];
  const due = dueAccessory(item.due_date);
  if (due) list.push(due);
  if (item.checklist_total > 0) {
    list.push({ icon: Icon.CheckList, text: `${item.checklist_done}/${item.checklist_total}`, tooltip: "Checklist" });
  }
  return list;
}

function tooltip(item: ItemSummary): string {
  return [KIND[item.kind].name, PRIORITY[item.priority].name, item.project?.name].filter(Boolean).join(" · ");
}

function emptyState(error: Error | undefined): Widget.EmptyState.Props {
  if (!error) return { title: "Nothing on today's list", subtitle: "Flag tasks for Today in DoResearch" };
  const problem = error instanceof DoResearchError ? error.problem : "other";
  switch (problem) {
    case "api-off":
      return { title: "Turn on DoResearch's local API", subtitle: "Settings → API → Enable local API" };
    case "app-closed":
      return { title: "DoResearch isn't running", subtitle: "Open it to see today's tasks" };
    case "unauthorized":
      return { title: "DoResearch rejected the token", subtitle: "The token was regenerated; reopen DoResearch" };
    default:
      return { title: "Couldn't load today's tasks", subtitle: error.message };
  }
}

async function run(title: string, work: () => Promise<void>) {
  try {
    await work();
    await showHUD(title);
  } catch (error) {
    await showToast({ style: Toast.Style.Failure, title: "DoResearch", message: (error as Error).message });
  }
}

export default function TodayWidget() {
  const { layout } = getPreferenceValues<Preferences.Widgets.Today>();
  const { data, error, isLoading, revalidate, mutate } = useCachedPromise(todayItems, [], {
    keepPreviousData: true,
    onError: () => {}, // Widgets can't show toasts on their own; the empty state explains the problem instead.
  });

  useEffect(() => {
    const timer = setInterval(revalidate, VISIBLE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [revalidate]);

  // A failed refresh hides the cached list: its actions would fail too, and the empty state says how to fix it.
  const items = error ? [] : (data?.items ?? []);

  const without = (id: string) => (current: Awaited<ReturnType<typeof todayItems>> | undefined) =>
    current && { total: current.total - 1, items: current.items.filter((i) => i.id !== id) };

  const cardActions = (
    <>
      <Action title="Open DoResearch" icon={Icon.AppWindow} onAction={openApp} />
      <Action
        title="Refresh"
        icon={Icon.ArrowClockwise}
        shortcut={Keyboard.Shortcut.Common.Refresh}
        onAction={revalidate}
      />
      <Action title="Configure Extension" icon={Icon.Gear} onAction={openExtensionPreferences} />
    </>
  );

  return (
    <Widget.List
      isLoading={isLoading}
      layout={layout === "tiles" ? Widget.List.Layout.Tiles : Widget.List.Layout.Rows}
      actions={<ActionPanel>{cardActions}</ActionPanel>}
    >
      <Widget.EmptyState {...emptyState(error)} />
      {items.map((item) => {
        const atTarget = item.progress_target !== null && item.progress_current >= item.progress_target;
        return (
          <Widget.List.Item
            key={item.id}
            id={item.id}
            title={item.title}
            subtitle={{ value: item.progress_label ?? item.status_label, color: STATUS_COLOR[item.status] }}
            icon={{
              value: { source: KIND[item.kind].icon, tintColor: PRIORITY[item.priority].color },
              tooltip: tooltip(item),
            }}
            accessories={accessories(item)}
            actions={
              <ActionPanel>
                <Action title="Open DoResearch" icon={Icon.AppWindow} onAction={openApp} />
                <Action
                  title="Mark as Done"
                  icon={Icon.CheckCircle}
                  shortcut={{ modifiers: ["cmd", "shift"], key: "d" }}
                  onAction={() =>
                    run(`Done: ${item.title}`, () =>
                      mutate(markDone(item), { optimisticUpdate: without(item.id) }).then(() => {}),
                    )
                  }
                />
                {item.tracks_progress && !atTarget && (
                  <Action
                    title="Add One to Progress"
                    icon={Icon.Plus}
                    shortcut={{ modifiers: ["cmd", "shift"], key: "=" }}
                    onAction={() =>
                      run(`${item.title}: ${item.progress_current + 1}/${item.progress_target}`, () =>
                        mutate(addProgress(item)).then(() => {}),
                      )
                    }
                  />
                )}
                <Action.CopyToClipboard title="Copy Title" content={item.title} />
                <ActionPanel.Section>{cardActions}</ActionPanel.Section>
              </ActionPanel>
            }
          />
        );
      })}
    </Widget.List>
  );
}
