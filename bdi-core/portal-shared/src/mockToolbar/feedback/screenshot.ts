import './modern-screenshot.js'

interface ModernScreenshot {
  domToCanvas(node: Node, options?: Record<string, unknown>): Promise<HTMLCanvasElement>
}

/** Renders a DOM node to a canvas, as the html-feedback skill's PNG export does. */
export const domToCanvas: ModernScreenshot['domToCanvas'] = (node, options) =>
  (globalThis as unknown as { modernScreenshot: ModernScreenshot }).modernScreenshot.domToCanvas(node, options)
