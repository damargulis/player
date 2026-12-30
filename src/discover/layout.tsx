import {atomicSave} from '../library/atomicSave';
import {DATA_DIR} from '../constants';
import fs from 'fs';
import {WidgetDefinition, WidgetInstance, WidgetSettings, WidgetSize} from './types';

/**
 * Which widgets are on the Discover tab, in what order, at what size and with what settings.
 * Saved to `DATA_DIR/discover.json`, outside library.json like the other volatile caches. The
 * functions that change a layout are pure, so the page's edits can be tested without it.
 */

const LAYOUT_FILE = () => `${DATA_DIR}/discover.json`;

export interface Layout {
  widgets: WidgetInstance[];
}

let counter = 0;

/** A fresh instance id; unique within a layout, which is all it needs. */
export function newInstanceId(type: string): string {
  counter += 1;
  return `${type}-${Date.now().toString(36)}-${counter}`;
}

export function instanceOf(definition: WidgetDefinition): WidgetInstance {
  return {id: newInstanceId(definition.type), settings: {}, size: definition.defaultSize, type: definition.type};
}

/** One of each widget, in registry order: what a first visit shows. */
export function defaultLayout(definitions: WidgetDefinition[]): Layout {
  return {widgets: definitions.map(instanceOf)};
}

/** Instances of widgets that no longer exist are dropped rather than rendered as broken. */
export function loadLayout(definitions: WidgetDefinition[]): Layout {
  try {
    const saved = JSON.parse(fs.readFileSync(LAYOUT_FILE(), 'utf8')) as Layout;
    const known = definitions.map((definition) => definition.type);
    return {widgets: (saved.widgets || []).filter((widget) => known.indexOf(widget.type) >= 0)};
  } catch (err) {
    return defaultLayout(definitions);
  }
}

export function saveLayout(layout: Layout): void {
  atomicSave(LAYOUT_FILE(), JSON.stringify(layout)).catch(() => undefined);
}

/** Moves the widget `id` to just before `beforeId`, or to the end when that is undefined. */
export function moveWidget(layout: Layout, id: string, beforeId?: string): Layout {
  const moving = layout.widgets.find((widget) => widget.id === id);
  if (!moving || id === beforeId) {
    return layout;
  }
  const rest = layout.widgets.filter((widget) => widget.id !== id);
  const index = beforeId === undefined ? rest.length : rest.findIndex((widget) => widget.id === beforeId);
  rest.splice(index < 0 ? rest.length : index, 0, moving);
  return {widgets: rest};
}

/**
 * Where a widget dropped on another lands: after it when dragged forward, before it when dragged
 * back. "Always before the target" meant dropping on the next widget changed nothing, and dragging
 * down the grid always landed one short, so letting go looked like it did nothing.
 */
export function dropWidget(layout: Layout, id: string, targetId: string | undefined): Layout {
  const from = layout.widgets.findIndex((widget) => widget.id === id);
  const to = targetId === undefined ? -1 : layout.widgets.findIndex((widget) => widget.id === targetId);
  if (from < 0 || to < 0 || from === to) {
    return to < 0 && from >= 0 ? moveWidget(layout, id, undefined) : layout;
  }
  if (from < to) {
    const next = layout.widgets[to + 1];
    return moveWidget(layout, id, next ? next.id : undefined);
  }
  return moveWidget(layout, id, targetId);
}

export function resizeWidget(layout: Layout, id: string, size: WidgetSize): Layout {
  return {widgets: layout.widgets.map((widget) => (widget.id === id ? {...widget, size} : widget))};
}

export function updateSettings(layout: Layout, id: string, settings: WidgetSettings): Layout {
  return {widgets: layout.widgets.map((widget) =>
    (widget.id === id ? {...widget, settings: {...widget.settings, ...settings}} : widget))};
}

export function removeWidget(layout: Layout, id: string): Layout {
  return {widgets: layout.widgets.filter((widget) => widget.id !== id)};
}

export function addWidget(layout: Layout, definition: WidgetDefinition): Layout {
  return {widgets: layout.widgets.concat([instanceOf(definition)])};
}
