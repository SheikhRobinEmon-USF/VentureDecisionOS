import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl py-16 text-center">
      <p className="eyebrow">404</p>
      <h1 className="mt-2 font-display text-3xl font-semibold">This page is not part of the workbench</h1>
      <p className="mt-3 text-ink-2">The address may be mistyped. Nothing was fabricated to fill it.</p>
      <Link href="/" className="btn btn-primary mt-6">Back to overview</Link>
    </div>
  );
}
