// The illustration is an actual projected height field. Points follow the negative gradient.
const { exp, sin, cos, sqrt, PI, min, max } = Math
const square = t => t * t
const hill = (x, y, cx, cy, wx, wy) => exp(-square((x - cx) / wx) - square((y - cy) / wy))

export function field(x, y, mode = 0) {
  if (mode === 1) return 0.65 * (x * x + y * y) + 0.18 * sin(4 * x) * cos(5 * y) - 0.48
  if (mode === 2) return 0.78 * sin(3 * x + 0.5) * cos(2.1 * y - 0.75) + 0.18 * y * y
  if (mode === 3) return (x * x - 0.92 * y * y) * 0.8 + 0.2 * cos(5 * y + x)
  if (mode === 4) return 0.4 * cos(5.5 * sqrt(x * x + y * y) + 0.1) + 0.35 * y - 0.14 * x
  if (mode === 5) return 0.67 * sin(3.2 * (x + y * 0.45)) + 0.4 * sin(3.2 * y - 1.3)
  return 1.43 * hill(x, y, -0.54, -0.32, 0.46, 0.54)
    - 0.86 * hill(x, y, 0.17, 0.18, 0.46, 0.45)
    + 0.93 * hill(x, y, 0.83, 0.04, 0.42, 0.62)
    - 0.46 * hill(x, y, -0.85, 0.8, 0.38, 0.43)
    + 0.16 * x - 0.15 * y
}

export function descent(mode) {
  const starts = [[-0.42, -0.4], [-0.75, -0.75], [0.29, -0.1], [-0.95, 0.07], [-0.95, -0.42], [-0.9, -0.7]]
  let [x, y] = starts[mode]
  const result = [[x, y]]
  const epsilon = 0.0001
  const f = (x, y) => field(x, y, mode)
  for (let i = 0; i < 12; i++) {
    const dx = (f(x + epsilon, y) - f(x - epsilon, y)) / (2 * epsilon)
    const dy = (f(x, y + epsilon) - f(x, y - epsilon)) / (2 * epsilon)
    const norm = Math.hypot(dx, dy)
    if (norm < 0.06) break
    let step = min(0.165 / norm, 0.12)
    const clamp = t => max(-1, min(1, t))
    const next = () => [clamp(x - dx * step), clamp(y - dy * step)]
    while (step > 0.0001 && f(...next()) >= f(x, y)) step *= 0.5
    const [nx, ny] = next()
    if (f(nx, ny) >= f(x, y) || Math.hypot(x - nx, y - ny) < 0.022) break
    x = nx
    y = ny
    result.push([x, y])
  }
  return result
}

function line(ctx, points, color, width, dash = []) {
  ctx.beginPath()
  ctx.setLineDash(dash)
  ctx.moveTo(...points[0])
  for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i])
  ctx.lineWidth = width
  ctx.strokeStyle = color
  ctx.stroke()
}

function color(t, light) {
  const stops = [[21, 35, 161], [55, 76, 222], [112, 139, 255], [170, 196, 255], [226, 234, 255]]
  const s = max(0, min(3.999, 4 * t))
  const i = Math.floor(s)
  return 'rgb(' + stops[i].map((x, k) =>
    Math.round(max(0, min(255, (x + (stops[i + 1][k] - x) * (s - i)) * light)))).join(',') + ')'
}

function draw(canvas, mode, rotation, compact) {
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  if (!width || !height) return
  const dpr = Math.min(window.devicePixelRatio || 1, compact ? 1.5 : 2.25)
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  const ctx = canvas.getContext('2d')
  ctx.scale(dpr, dpr)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const angle = 0.53 + rotation * PI / 2
  const c = cos(angle), s = sin(angle)
  const span = min(width * 0.304, height * (mode === 0 ? 0.471 : 0.487))
  const cx = width * 0.5
  const cy = height * (mode === 0 ? 0.563 : 0.503)
  const f = (x, y) => field(x, y, mode)
  const pos = (x, y, z = f(x, y)) => [
    cx + span * (x * c - y * s),
    cy + span * (0.485 * (x * s + y * c) - 0.51 * z)
  ]
  const base = -0.56
  const shadow = ctx.createRadialGradient(cx, cy + span * 0.37, 0, cx, cy + span * 0.37, span * 1.26)
  shadow.addColorStop(0, 'rgba(61,74,189,.16)')
  shadow.addColorStop(1, 'rgba(112,146,255,0)')
  ctx.fillStyle = shadow
  ctx.fillRect(0, 0, width, height)
  for (let i = -10; i <= 10; i++) {
    const v = i / 6
    line(ctx, [pos(v, -1.55, base), pos(v, 1.55, base)], 'rgba(56,77,195,.115)', 0.67)
    line(ctx, [pos(-1.55, v, base), pos(1.55, v, base)], 'rgba(56,77,195,.115)', 0.67)
  }
  const axes = [[pos(-1.32, 0, base), pos(1.37, 0, base)], [pos(0, -1.33, base), pos(0, 1.31, base)]]
  for (const axis of axes) line(ctx, axis, 'rgba(37,55,159,.45)', 0.9, [3, 4])
  // Sample in back-to-front order so the visible side of the surface occludes its far side.
  const n = compact ? 44 : 84
  const grid = []
  const vx = i => (i * 2 / n - 1) * Math.sign(s)
  const vy = i => (i * 2 / n - 1) * Math.sign(c)
  for (let i = 0; i <= n; i++) {
    const row = []
    for (let j = 0; j <= n; j++) {
      const x = vx(i), y = vy(j)
      row.push({ xy: pos(x, y), z: f(x, y) })
    }
    grid.push(row)
  }
  ctx.setLineDash([])
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const a = grid[i][j], b = grid[i + 1][j], d = grid[i][j + 1], e = grid[i + 1][j + 1]
    const dx = (b.z - a.z) * n / 2, dy = (d.z - a.z) * n / 2
    const light = max(0.69, min(1.12, 0.99 + (dx * 0.19 - dy * 0.34) / sqrt(1 + dx * dx + dy * dy)))
    const paint = color(0.56 + 0.31 * (a.z + b.z + d.z + e.z) * 0.25, light)
    ctx.beginPath()
    ctx.moveTo(...a.xy)
    ctx.lineTo(...b.xy)
    ctx.lineTo(...e.xy)
    ctx.lineTo(...d.xy)
    ctx.closePath()
    ctx.fillStyle = paint
    ctx.fill()
    ctx.strokeStyle = paint
    ctx.lineWidth = 0.85
    ctx.stroke()
    if (!(i % 2)) line(ctx, [a.xy, d.xy], 'rgba(31,49,164,.49)', 0.74)
    if (!(j % 2)) line(ctx, [a.xy, b.xy], 'rgba(35,55,192,.57)', 0.74)
  }
  const edges = [grid[n], grid.map(r => r[n])]
  for (const edge of edges) line(ctx, edge.map(p => p.xy), 'rgba(43,55,178,.85)', 1.1)
  const path = descent(mode).map(([x, y]) => pos(x, y))
  if (path.length) {
    line(ctx, path, 'rgba(255,255,255,.87)', 4)
    line(ctx, path, '#f46628', 2.35)
    path.forEach(([x, y], i) => {
      const end = i === 0 || i === path.length - 1
      ctx.beginPath()
      ctx.arc(x, y, end ? 5 : 3, 0, 2 * PI)
      ctx.fillStyle = '#ff6b24'
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = end ? 2.3 : 1.6
      ctx.fill()
      ctx.stroke()
    })
    if (!compact && width > 420) {
      ctx.fillStyle = '#222f8d'
      ctx.font = 'italic 18px Georgia, serif'
      const [x, y] = path[0]
      ctx.fillText('x₀', x + 7, y - 9)
    }
  }
}

export function surface(canvas, index, rotate) {
  if (!canvas) return () => {}
  let angle = 0, last = ''
  const update = () => {
    const key = [canvas.clientWidth, canvas.clientHeight, angle].join('-')
    if (last === key) return
    last = key
    draw(canvas, index % 6, angle, canvas.clientWidth < 400)
  }
  rotate?.addEventListener('click', () => { angle = (angle + 1) % 4; update() })
  const observer = new ResizeObserver(update)
  observer.observe(canvas)
  update()
  return () => observer.disconnect()
}
