import Link from "next/link";
import { SiteHeader } from "./site-header";
import styles from "./site.module.css";

const SCENES = [
  {
    className: `${styles.scene} ${styles.sceneWide} ${styles.sleep}`,
    title: "Sleep",
    copy: "A slower voice for the hour when the house finally goes quiet.",
  },
  {
    className: `${styles.scene} ${styles.water}`,
    title: "A restless mind",
    copy: "When the day is still loud and you need it to loosen.",
  },
  {
    className: `${styles.scene} ${styles.forest}`,
    title: "Focus",
    copy: "A few clear minutes before the work that needs you.",
  },
];

const QUOTES = [
  {
    text: "I stopped scrolling and actually lay down. It felt like someone had been in the room with my day.",
    name: "Maya L., Portland",
  },
  {
    text: "Ten minutes before a flight. It named the tightness in my chest without making a fuss of it.",
    name: "Jonah P., Berlin",
  },
  {
    text: "I use the fifteen-minute one when the evening is finally mine. It never sounds like a template.",
    name: "Elena V., Lisbon",
  },
];

const FAQS = [
  {
    q: "How much does For Me cost?",
    a: "Monthly is $14.99. Yearly is $89.99, billed once. Every account starts with a 7-day free trial.",
  },
  {
    q: "How does the free trial work?",
    a: "When you create an account, seven days begin and you can listen right away. A card is only requested when you choose Monthly or Yearly.",
  },
  {
    q: "Can I cancel?",
    a: "Yes. Cancel whenever you like. If you have already paid for a period, you can keep listening until that period ends.",
  },
  {
    q: "Where can I listen?",
    a: "In the browser, on your phone or your computer. There is nothing to install.",
  },
  {
    q: "What happens to what I share?",
    a: "The words you type are used to write and speak that meditation. We do not sell them. Your account, profile, and subscription are described in the",
    privacy: true,
  },
  {
    q: "Is this therapy?",
    a: "No. For Me is a guided meditation practice. It is not medical care, a diagnosis, or a substitute for a clinician.",
  },
  {
    q: "What lengths can I choose?",
    a: "Five, ten, or fifteen minutes. You pick the length each time you begin.",
  },
];

/**
 * Calm-style marketing homepage. Auth, playback, and billing stay on their existing routes.
 */
export function SiteHome({ fontClass }: { fontClass: string }) {
  return (
    <div className={`${fontClass} ${styles.page}`}>
      <SiteHeader />

      <main>
        <section className={styles.hero}>
          <div className={styles.heroInner}>
            <div className={styles.heroCopy}>
              <p className={styles.eyebrow}>AI guided meditation</p>
              <h1 className={styles.heroTitle}>Made for this moment.</h1>
              <p className={styles.heroLead}>
                Tell For Me how you feel. It writes a meditation for that, then speaks it over a
                quiet soundscape. Five, ten, or fifteen minutes that belong to right now.
              </p>
              <div className={styles.heroActions}>
                <Link href="/login" className={styles.btn}>
                  Get started
                </Link>
                <a href="#how" className={`${styles.btn} ${styles.btnGhost}`}>
                  How it works
                </a>
              </div>
            </div>

            <div className={styles.visual} role="img" aria-label="Warm dusk light over a quiet shore">
              <div className={styles.visualShade} />
              <div className={styles.glass}>
                <p className={styles.glassLabel}>Tonight</p>
                <p className={styles.glassLine}>Let the day settle. You do not have to carry all of it.</p>
                <div className={styles.track} aria-hidden="true">
                  <span />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="how" className={`${styles.section} ${styles.light}`}>
          <div className={styles.wrap}>
            <p className={styles.kicker}>How it works</p>
            <h2 className={styles.sectionTitle}>Three quiet steps.</h2>
            <p className={styles.sectionLead}>
              Nothing to learn. You say where you are, and For Me meets you there.
            </p>
            <div className={styles.steps}>
              <article className={styles.step}>
                <p className={styles.stepNum}>01</p>
                <h3>Tell us how you feel</h3>
                <p>A few honest words. No mood list, no form to complete.</p>
              </article>
              <article className={styles.step}>
                <p className={styles.stepNum}>02</p>
                <h3>AI crafts your meditation</h3>
                <p>A script written for your state, spoken in a voice made for this sitting.</p>
              </article>
              <article className={styles.step}>
                <p className={styles.stepNum}>03</p>
                <h3>Breathe, listen, unwind</h3>
                <p>Close your eyes. The words move with the voice, and the sound stays soft underneath.</p>
              </article>
            </div>
          </div>
        </section>

        <section className={`${styles.section} ${styles.dusk}`}>
          <div className={styles.wrap}>
            <p className={styles.kicker}>The session</p>
            <h2 className={styles.sectionTitle}>Shaped around you.</h2>
            <p className={styles.sectionLead}>
              Sleep, a restless mind, or a hard afternoon. Name it in your own words.
            </p>
            <div className={styles.featureGrid}>
              {SCENES.map((scene) => (
                <article key={scene.title} className={scene.className}>
                  <div>
                    <h3>{scene.title}</h3>
                    <p>{scene.copy}</p>
                  </div>
                </article>
              ))}
            </div>

            <div className={styles.facts}>
              <article className={styles.fact}>
                <h3>Five, ten, or fifteen</h3>
                <div className={styles.lengths} aria-hidden="true">
                  <span>
                    5<small>min</small>
                  </span>
                  <span>
                    10<small>min</small>
                  </span>
                  <span>
                    15<small>min</small>
                  </span>
                </div>
                <p>You choose the length each time. The session is written to fill it.</p>
              </article>
              <article className={styles.fact}>
                <h3>A voice for this sitting</h3>
                <p>Not a clip from a library. The guidance is spoken for the meditation just written for you.</p>
              </article>
              <article className={styles.fact}>
                <h3>Voice and ambience, apart</h3>
                <p>Spoken guidance and a background soundscape stay on separate tracks, so neither has to shout.</p>
              </article>
              <article className={styles.fact}>
                <h3>Only what you just said</h3>
                <p>The session starts from the words you typed. It is not a generic theme picked from a menu.</p>
              </article>
            </div>
          </div>
        </section>

        <section id="pricing" className={`${styles.section} ${styles.light}`}>
          <div className={styles.wrap}>
            <p className={styles.kicker}>Pricing</p>
            <h2 className={styles.sectionTitle}>Begin with seven quiet days.</h2>
            <p className={styles.sectionLead}>
              The trial is free. A subscription starts only when you choose one.
            </p>
            <div className={styles.plans}>
              <article className={styles.plan}>
                <h3 className={styles.planName}>7-Day Free Trial</h3>
                <p className={styles.price}>
                  $0 <span>for 7 days</span>
                </p>
                <p>Listen right away. After the trial, continue only if you pick Monthly or Yearly.</p>
                <Link href="/login" className={`${styles.btn} ${styles.btnDark}`}>
                  Get started
                </Link>
              </article>
              <article className={styles.plan}>
                <h3 className={styles.planName}>Monthly</h3>
                <p className={styles.price}>
                  $14.99 <span>/ month</span>
                </p>
                <p>Unlimited sessions, billed each month. Cancel whenever you like.</p>
                <Link href="/login" className={`${styles.btn} ${styles.btnDark}`}>
                  Get started
                </Link>
              </article>
              <article className={`${styles.plan} ${styles.planFeatured}`}>
                <h3 className={styles.planName}>
                  Yearly <span className={styles.save}>Save 50%</span>
                </h3>
                <p className={styles.price}>
                  $89.99 <span>/ year</span>
                </p>
                <p>About $7.50 a month, billed once a year. The same sessions, a quieter price.</p>
                <Link href="/login" className={styles.btn}>
                  Get started
                </Link>
              </article>
            </div>
          </div>
        </section>

        <section className={`${styles.section} ${styles.dusk}`}>
          <div className={styles.wrap}>
            <div className={styles.quotesHead}>
              <div>
                <p className={styles.kicker}>Listeners</p>
                <h2 className={styles.sectionTitle}>After the noise drops.</h2>
              </div>
              <p className={styles.placeholder}>Placeholder quotes — to be replaced with real listener words.</p>
            </div>
            <div className={styles.quotes}>
              {QUOTES.map((quote) => (
                <blockquote key={quote.name} className={styles.quote}>
                  <p>{quote.text}</p>
                  <footer>{quote.name}</footer>
                </blockquote>
              ))}
            </div>
          </div>
        </section>

        <section id="faq" className={`${styles.section} ${styles.lightAlt}`}>
          <div className={styles.wrap}>
            <p className={styles.kicker}>FAQ</p>
            <h2 className={styles.sectionTitle}>A few plain answers.</h2>
            <div className={styles.faqList}>
              {FAQS.map((item) => (
                <details key={item.q}>
                  <summary>
                    {item.q}
                    <span className={styles.plus} aria-hidden="true" />
                  </summary>
                  <p>
                    {item.a}
                    {"privacy" in item && item.privacy ? (
                      <>
                        {" "}
                        <Link href="/privacy">Privacy Policy</Link>.
                      </>
                    ) : null}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.wrap} ${styles.footerGrid}`}>
          <div>
            <Link href="/" className={styles.logo}>
              FOR ME
            </Link>
            <p>AI guided meditation, made for the moment you are in.</p>
          </div>
          <div>
            <h2>Explore</h2>
            <a href="#how">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
            <Link href="/login">Sign in</Link>
          </div>
          <div>
            <h2>Legal</h2>
            <Link href="/privacy">Privacy Policy</Link>
            <Link href="/terms">Terms of Service</Link>
          </div>
          <div>
            <h2>Contact</h2>
            <a href="mailto:hello@forme.app">hello@forme.app</a>
            <p className={styles.social}>Instagram — coming soon</p>
            <p className={styles.social}>X — coming soon</p>
          </div>
        </div>
        <div className={`${styles.wrap} ${styles.copy}`}>© {new Date().getFullYear()} For Me</div>
      </footer>
    </div>
  );
}
