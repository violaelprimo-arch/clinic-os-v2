// Re-mounts on every admin navigation, giving each screen the same short
// enter animation (CSS only, disabled under prefers-reduced-motion).
export default function AdminTemplate({ children }: { children: React.ReactNode }) {
  return <div className="motion-page">{children}</div>
}
