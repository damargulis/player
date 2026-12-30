import {stereogum} from './widgets/stereogum';
import {WidgetDefinition} from './types';

/**
 * Every widget the Discover tab can show, in the order a first visit lays them out. Add a widget
 * by writing `widgets/<name>.tsx` exporting a `WidgetDefinition` and listing it here.
 */
export const WIDGETS: WidgetDefinition[] = [
  stereogum,
];

export function widgetByType(type: string): WidgetDefinition | undefined {
  return WIDGETS.find((widget) => widget.type === type);
}
