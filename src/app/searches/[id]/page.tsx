import { notFound } from "next/navigation";
import { listed } from "../../../demo/recorded.ts";

export const dynamicParams = false;
export const generateStaticParams = () => listed.map((l) => ({ id: l.id }));

export default async function RecordedSearch({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const search = listed.find((l) => l.id === id);
  if (!search) notFound();
  const blocks = [...new Set(search.found.map((f) => f.capability))];
  return (
    <main className="ev">
      <header className="ev-head">
        <a href="/" className="lp-logo ev-logo"><span className="lp-mark" aria-hidden="true">m</span>manth</a>
      </header>
      <section className="ev-case">
        <h1 className="ev-idea">{search.idea}</h1>
        <p className="ev-note">A real search, recorded on 16 December 2026. Manth found {search.found.length} projects. How well each one fits is a judgment by AI and can be wrong.</p>
        {blocks.map((b) => (
          <section key={b} className="rs-block">
            <h2>{b}</h2>
            <ol className="ev-list">
              {search.found.filter((f) => f.capability === b).map((f) => (
                <li key={f.repo}>
                  <img src={`/api/img?avatar=${encodeURIComponent(f.repo.split("/")[0]!)}`} alt="" width={32} height={32} loading="lazy" />
                  <div className="ev-main">
                    <a href={`https://github.com/${f.repo}`} target="_blank" rel="noopener noreferrer">{f.repo}</a>
                    <p>{f.claim}</p>
                    {f.url.startsWith("https://github.com/") && f.url.includes("/blob/") && <a className="ev-code" href={f.url} target="_blank" rel="noopener noreferrer">Open the code it was judged on</a>}
                  </div>
                  <span className={`pc-fit ${f.fit}`}>{f.fit === "strong" ? "Strong fit" : f.fit === "partial" ? "Partial fit" : ""}</span>
                </li>
              ))}
            </ol>
          </section>
        ))}
        <p className="ev-nav"><a className="btn btn-primary" href="/">See the other searches</a></p>
      </section>
    </main>
  );
}
