/** Feature-edge extraction off the main thread, on a copy of the mesh positions and index. */
import { featureEdges } from '../lib/featureEdges'

self.onmessage = (event) => {
  const { id, positions, index, threshold } = event.data
  try {
    const edges = featureEdges(positions, index, threshold)
    self.postMessage({ id, edges }, [edges.buffer])
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) })
  }
}
