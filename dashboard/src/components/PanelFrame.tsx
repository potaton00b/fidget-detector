// PanelFrame.tsx — shared chrome (border + title) wrapping every panel.
//
// Panels never render chrome themselves; all visual consistency is here.

import type { ReactNode } from "react";
import type { PanelConfig } from "../types";

interface Props {
  panel: PanelConfig;
  children: ReactNode;
}

export function PanelFrame({ panel, children }: Props) {
  return (
    <section
      className="panel-frame"
      style={{
        gridColumn: panel.grid.col,
        gridRow: panel.grid.row,
      }}
    >
      <div className="panel-title">{panel.title}</div>
      <div className="panel-body">{children}</div>
    </section>
  );
}
