import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { NODE_TYPES } from '../../../lib/graph/graphDocument'
import type { GraphNode } from '../../../lib/graph/graphDocument'
import { piecesFromRule } from '../../../lib/graph/graphOutline'
import { countsOf } from '../../../lib/graph/graphReadOnly'
import type { ValueOf } from '../../../lib/graph/graphReadOnly'
import OutlineDrawing from './OutlineDrawing'

/** What an outline whose points are placed by a rule looks like with these values; nothing for any other node. */
export default function RuleOutline({ node, valueOf }: { node: GraphNode; valueOf: ValueOf }) {
  const { t } = useLanguage()
  const spec = NODE_TYPES[node.type]
  if (spec?.output !== 'profile' || spec.params.x?.kind !== 'series' || spec.params.y?.kind !== 'series') return null
  const pieces = piecesFromRule(valueOf(node, 'x'), valueOf(node, 'y'), countsOf(node, valueOf).i)
  if (!pieces) return null
  return <div className="my-1 max-w-[20rem]"><OutlineDrawing pieces={pieces} smooth={valueOf(node, 'smooth') === true} label={t('graph.rule_drawing')} /></div>
}
