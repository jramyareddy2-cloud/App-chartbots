/* Re-mounted on every navigation inside the console, so each page fades in. */
export default function ConsoleTemplate({ children }: { children: React.ReactNode }) {
  return <div className="rca-page-in">{children}</div>;
}
