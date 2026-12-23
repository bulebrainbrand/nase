import { defineMachine } from "nase";
import { defineRevisionMachineFrom } from "@nase/revision";
import { createMount, h, type SnapshotOf, type VNode } from "@nase/jsx";

type NoteExtra = { readonly typedCount: number };

const documentDefinition = defineMachine<{ note: { text: string } }, NoteExtra>()({
  initial: { state: "note", value: { text: "" }, typedCount: 0 },
  states: {
    note: {
      transitions: {
        type: (curr, text: string) => ({ ...curr, value: { text } }),
        input: (curr) => ({ ...curr, typedCount: curr.typedCount + 1 }),
      },
    },
  },
});

const viewDefinition = defineMachine<{
  editing: Record<string, never>;
  preview: Record<string, never>;
}>()({
  initial: { state: "editing", value: {} },
  states: {
    editing: {
      transitions: {
        showPreview: () => ({ state: "preview", value: {} }),
      },
    },
    preview: {
      transitions: {
        edit: () => ({ state: "editing", value: {} }),
      },
    },
  },
});

const revisionDefinition = defineRevisionMachineFrom(documentDefinition, { limit: 20 });

function NotePanel(
  view: SnapshotOf<typeof viewDefinition>,
  doc: SnapshotOf<typeof revisionDefinition>,
): VNode {
  return (
    <section class="panel" data-panel="revision">
      <h2>Note editor</h2>
      <p data-revision-state>{`view: ${view.state}`}</p>
      {view.state === "editing" ? (
        <div class="wizard-step">
          <label>
            Text
            <textarea
              rows={4}
              value={doc.value.text}
              placeholder="Type something, then undo it"
              onInput={(event) => {
                doc.actions.type(event.currentTarget.value);
                doc.actions.input();
              }}
            />
          </label>
          <div class="controls">
            <button type="button" onClick={() => view.actions.showPreview()}>
              Preview
            </button>
          </div>
        </div>
      ) : (
        <div class="wizard-step">
          <p data-revision-preview>{doc.value.text || "(empty)"}</p>
          <div class="controls">
            <button type="button" onClick={() => view.actions.edit()}>
              Edit
            </button>
          </div>
        </div>
      )}
      <div class="controls">
        <button type="button" disabled={doc.past.length === 0} onClick={() => doc.actions.undo()}>
          Undo
        </button>
        <button type="button" disabled={doc.future.length === 0} onClick={() => doc.actions.redo()}>
          Redo
        </button>
      </div>
      <p data-revision-history>
        {`past: ${doc.past.length} / future: ${doc.future.length} / typed: ${doc.typedCount}`}
      </p>
    </section>
  );
}

export function revisionSite(): () => VNode {
  const documentMachine = revisionDefinition.spawn();
  const viewMachine = viewDefinition.spawn();
  const DocumentMount = createMount(documentMachine);
  const ViewMount = createMount(viewMachine);

  return () => (
    <section class="site" data-site="revision">
      <div class="site-body">
        <p class="eyebrow">Site: revision</p>
        <h1>Undo/redo as a machine wrapper</h1>
        <p class="lede">
          The document and the view mode are orthogonal, so they are separate machines:
          defineRevisionMachineFrom wraps only the document, and editing/preview lives in its own
          machine. Undo rewinds the text and never touches the mode. Each keystroke dispatches two
          actions: type changes the value and pushes a history entry, while input only increments
          typedCount in Extra, outside the timeline, so it creates no history and undo never rewinds
          it. Typing pushes one history entry per keystroke, because revision does not coalesce.
        </p>
        <div class="panel-grid">
          <ViewMount render={(view) => <DocumentMount render={(doc) => NotePanel(view, doc)} />} />
        </div>
      </div>
    </section>
  );
}
