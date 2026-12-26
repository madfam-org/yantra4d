interface WidgetParameter {
  id: string
  widget?: { type: string }
}

/** A known widget takes the place of a parameter's ordinary input. */
export function parameterWidget(parameter: WidgetParameter, engine?: string) {
  // The implicit engine consumes topology_type as 0, 1 or 2 even when
  // the pinned lattice declares it with a custom widget.
  if (parameter.id === 'topology_type' && engine === 'implicit') return 'tpms-topology'
  const kind = parameter.widget?.type
  switch (kind) {
    case 'color':
    case 'color-gradient':
    case 'component-picker':
    case 'tpms-topology':
      return kind
    default:
      return undefined
  }
}
