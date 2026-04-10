// LabelModal.tsx — modal to label a recording after stopping it.
// High-contrast styling consistent with the rest of the dashboard.

import { useState } from "react";

interface Props {
  onSave: (label: "fidgeting" | "non_fidgeting", notes: string) => void;
  onCancel: () => void;
}

export function LabelModal({ onSave, onCancel }: Props) {
  const [label, setLabel] = useState<"fidgeting" | "non_fidgeting">("fidgeting");
  const [notes, setNotes] = useState("");

  return (
    <div className="modal-overlay">
      <div className="modal">
        <div className="modal-title">Label Recording</div>
        <div className="modal-body">
          <div className="modal-radio-row">
            <label className="modal-radio-label">
              <input
                type="radio"
                name="label"
                value="fidgeting"
                checked={label === "fidgeting"}
                onChange={() => setLabel("fidgeting")}
              />
              {" "}fidgeting
            </label>
            <label className="modal-radio-label">
              <input
                type="radio"
                name="label"
                value="non_fidgeting"
                checked={label === "non_fidgeting"}
                onChange={() => setLabel("non_fidgeting")}
              />
              {" "}non_fidgeting
            </label>
          </div>
          <textarea
            className="modal-notes"
            placeholder="Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
          />
        </div>
        <div className="modal-footer">
          <button className="modal-btn" onClick={() => onSave(label, notes)}>
            Save
          </button>
          <button className="modal-btn" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
