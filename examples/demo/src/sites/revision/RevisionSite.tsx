import { defineMachine } from "nase";
import { defineRevisionMachineFrom } from "@nase/revision";
import { createMount, h, type SnapshotOf, type VNode } from "@nase/jsx";

type NoteValues = {
  editing: { text: string };
  preview: { text: string };
};

type NoteExtra = { readonly saveCount: number };

const noteDefinition = defineMachine<NoteValues, NoteExtra>()({
  initial: { state: "editing", value: { text: "" }, saveCount: 0 },
  states: {
    editing: {
      transitions: {
        input: (curr, text: string) => ({ ...curr, value: { text } }),
        showPreview: (curr) => ({ ...curr, state: "preview" }),
        save: (curr) => ({ ...curr, saveCount: curr.saveCount + 1 }),
      },
    },
    preview: {
      transitions: {
        edit: (curr) => ({ ...curr, state: "editing" }),
        save: (curr) => ({ ...curr, saveCount: curr.saveCount + 1 }),
      },
    },
  },
});

const revisionDefinition = defineRevisionMachineFrom(noteDefinition, { limit: 20 });

function NotePanel(props: SnapshotOf<typeof revisionDefinition>): VNode {
  return (
    <section class="panel" data-panel="revision">
      <h2>Note editor</h2>
      <p data-revision-state>{`state: ${props.state}`}</p>
      {props.state === "editing" ? (
        <div class="wizard-step">
          <label>
            Text
            <textarea
              rows={4}
              value={props.value.text}
              placeholder="Type something, then undo it"
              onInput={(event) => props.actions.input(event.currentTarget.value)}
            />
          </label>
          <div class="controls">
            <button type="button" onClick={() => props.actions.showPreview()}>
              Preview
            </button>
          </div>
        </div>
      ) : (
        <div class="wizard-step">
          <p data-revision-preview>{props.value.text || "(empty)"}</p>
          <div class="controls">
            <button type="button" onClick={() => props.actions.edit()}>
              Edit
            </button>
          </div>
        </div>
      )}
      <div class="controls">
        <button
          type="button"
          disabled={props.past.length === 0}
          onClick={() => props.actions.undo()}
        >
          Undo
        </button>
        <button
          type="button"
          disabled={props.future.length === 0}
          onClick={() => props.actions.redo()}
        >
          Redo
        </button>
        <button type="button" onClick={() => props.actions.save()}>
          Save
        </button>
      </div>
      <p data-revision-history>
        {`past: ${props.past.length} / future: ${props.future.length} / saves: ${props.saveCount}`}
      </p>
    </section>
  );
}

export function revisionSite(): () => VNode {
  const noteMachine = revisionDefinition.spawn();
  const NoteMount = createMount(noteMachine);

  return () => (
    <section class="site" data-site="revision">
      <div class="site-body">
        <p class="eyebrow">Site: revision</p>
        <h1>Undo/redo as a machine wrapper</h1>
        <p class="lede">
          The note editor is a plain two-state machine. defineRevisionMachineFrom wraps it and adds
          undo/redo to every state, with the history visible as past/future on the snapshot. Undo
          crosses state boundaries, so undoing from preview lands back in editing. The save count
          lives in Extra, outside the timeline: saving creates no history entry, and undo never
          rewinds it. Typing pushes one history entry per keystroke, because revision does not
          coalesce.
        </p>
        <div class="panel-grid">
          <NoteMount render={NotePanel} />
        </div>
      </div>
    </section>
  );
}
