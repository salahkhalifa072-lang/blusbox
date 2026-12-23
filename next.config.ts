import type { NextConfig } from "next";

/**
 * blusbox.nl is the canonical host; www.blusbox.nl redirects to it.
 *
 * Both names must resolve — plenty of people type "www" out of habit, and
 * link scanners do too — but only one may serve content, or the same page
 * exists at two URLs and search engines split the ranking between them.
 * The redirect is permanent so the canonical is unambiguous.
 *
 * Hosting platforms can do this at the edge as well. Keeping it here means
 * the behaviour is identical wherever the app runs.
 */
const nextConfig: NextConfig = {
  /**
   * De end-to-end-suite bouwt naar een eigen map.
   *
   * Zonder dit schrijft `npm run build` in dezelfde `.next` als een
   * draaiende `next dev`, en die valt daar prompt van om met een 500. Dat
   * kost elke keer een herstart voordat je doorhebt waar het aan lag.
   */
  distDir: process.env.NEXT_DIST_DIR || ".next",

  /**
   * Bijlagen bij een antwoord in Berichten gaan via een server action.
   * Standaard laat Next daar 1 MB door; een testrapport is al snel groter.
   * 4,5 MB is ook wat Vercel per verzoek aanneemt, dus hoger heeft geen
   * zin. De bijlagen zelf mogen samen 4 MB zijn (src/lib/bijlagen.ts); de
   * rest is ruimte voor de tekst.
   */
  experimental: {
    serverActions: { bodySizeLimit: "4.5mb" },
  },

  /**
   * No host redirect here on purpose.
   *
   * An earlier version redirected www to the apex. Vercel was configured
   * to redirect the apex to www, so the two rules bounced against each
   * other and every URL became an infinite redirect — the whole site was
   * unreachable, including robots.txt and the sitemap.
   *
   * Exactly one layer may own the canonical host. That is the hosting
   * platform, because it is also the layer that issues the certificates
   * and cannot be overruled from here. Set the preferred domain in
   * Vercel, and point NEXT_PUBLIC_SITE_URL at the same host so canonical
   * tags and the sitemap agree with it.
   */

  /**
   * Eén makkelijk te onthouden adres voor de inlogpagina: /login.
   *
   * Bewust maar één. Extra adressen maken een site niet onveiliger (ze
   * wijzen naar hetzelfde formulier, en bots vinden dat toch), maar ze
   * maken hem ook niet veiliger. Wat wél beschermt, zit in het inloggen
   * zelf: wachtwoord, code uit de app, slot na foute codes. Bekende
   * scanpaden als /admin en /wp-admin geven gewoon een 404, zodat
   * scanners hier niets herkennen. Tijdelijk (307), zodat browsers het
   * niet voor altijd onthouden.
   */
  async redirects() {
    return [{ source: "/login", destination: "/account", permanent: false }];
  },

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Baseline. A full CSP lands with the payment provider in §14
          // step 6, since Mollie's domains need allow-listing.
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ],
      },
      {
        // Generated media is immutable: the filename changes when the
        // asset does, so it can be cached for a year.
        source: "/media/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
