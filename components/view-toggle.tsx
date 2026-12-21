// A pure link-based view switcher: table is always the first/default option
// (PRD §12), the alternative is one query param away. Plain anchors (no
// client JS, no state) so it renders and works identically for a signed-out
// public visitor and a logged-in PM — reuses the existing .segmented control
// styling rather than inventing a new one.
export default function ViewToggle({
  current,
  options,
  searchParams,
}: {
  current: string;
  options: { value: string; label: string }[];
  searchParams: Record<string, string>;
}) {
  return (
    <div className="segmented">
      {options.map((opt) => {
        const params = new URLSearchParams(searchParams);
        if (opt.value === options[0].value) params.delete("view");
        else params.set("view", opt.value);
        const qs = params.toString();
        return (
          <a
            key={opt.value}
            href={qs ? `?${qs}` : "?"}
            className={opt.value === current ? "active" : ""}
          >
            {opt.label}
          </a>
        );
      })}
    </div>
  );
}
