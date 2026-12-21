"use client";

import React from "react";

// The date this policy last changed: update it with the policy (not today's date, which would change every visit)
const LAST_UPDATED = "December 21, 2026";

const h2 = "text-2xl font-bold text-slate-800 mt-10 mb-4";
const h3 = "text-lg font-bold text-slate-800 mt-6 mb-2";
const list = "list-disc pl-6 mb-4 space-y-2";
const link = "text-amber-600 hover:underline";

export default function PrivacyPolicyPageClient() {
  return (
    <div className="flex flex-col min-h-screen bg-gradient-to-br from-slate-50 via-white to-stone-50 text-slate-900">
      <main className="flex-1 px-6 py-16">
        <div className="max-w-4xl mx-auto bg-white p-8 md:p-12 rounded-3xl shadow-xl border border-slate-100">
          <h1 className="text-4xl md:text-5xl font-black mb-8 text-slate-800">Privacy Policy</h1>

          <div className="prose prose-lg max-w-none text-slate-600">
            <p className="mb-6">Last updated: {LAST_UPDATED}</p>

            {/* The short version, first: what people most want to know */}
            <div className="mb-8 rounded-2xl border border-amber-200 bg-amber-50/60 p-6">
              <p className="mb-3 font-bold text-slate-800">Your photos, in short</p>
              <ul className="list-disc pl-6 space-y-2">
                <li>Photos you open in the design editor or try on, and your camera during live try-on, are processed <strong>in your browser, on your device</strong>. They are not uploaded to our servers.</li>
                <li>We do not store, keep copies of, or look at your photos or camera video, and we never sell them or use them to train AI models.</li>
                <li>The only time a design image reaches us is when <strong>you choose</strong> to submit it to the community gallery.</li>
                <li>Try-on pictures you download are saved straight to your own device.</li>
              </ul>
            </div>

            <h2 className={h2}>1. Introduction</h2>
            <p className="mb-4">
              Welcome to DesignIt (&quot;we,&quot; &quot;our,&quot; or &quot;us&quot;). DesignIt is a design studio and try-on tool that runs in your web browser. This Privacy Policy explains what information we collect, what we do not collect, and how your photos are handled when you use our website and design tools.
            </p>

            <h2 className={h2}>2. Your Photos and Camera</h2>
            <p className="mb-4">
              DesignIt is built so that your photos stay with you. The tools that look at pictures (finding the pieces in a picture, fitting a garment to a person, finding a face, neck or shoulders for jewellery) run inside your browser. Your browser downloads the software and models these tools need, and then does all the work on your own device.
            </p>

            <h3 className={h3}>Pictures you open in the design editor</h3>
            <p className="mb-4">
              When you upload a picture to the design editor or pick a template, the picture is read and analysed in your browser to find the necklaces, earrings, clothes and other pieces in it. The picture is not sent to our servers. Your work on the canvas stays in your browser and is cleared when you leave or reload the page, unless you choose to submit a design (see section 3).
            </p>

            <h3 className={h3}>Photo try-on</h3>
            <p className="mb-4">
              When you choose a photo for Photo Try-On, it is opened and processed in your browser to fit your design to the person in it. It is not uploaded, and we never receive it. The finished picture is only saved if you click Download, and then only to your own device. Downloaded pictures carry a small DesignIt watermark.
            </p>

            <h3 className={h3}>Live try-on and your camera</h3>
            <p className="mb-4">
              Live try-on uses your camera only after you allow it in your browser. The video is processed frame by frame in your browser to place the design on you, and is not recorded, uploaded or stored. Switching to Photo Try-On releases the camera, and you can withdraw camera permission at any time in your browser settings.
            </p>

            <h3 className={h3}>Face and body landmarks</h3>
            <p className="mb-4">
              To place a necklace, earrings or a garment, the tools estimate where a person&apos;s face, neck, shoulders, arms and hips are in a photo or video frame. These positions are calculated in your browser&apos;s memory, used only to draw the preview, and discarded. They are not stored, not sent to us, and not used to identify anyone. We do not create or keep facial recognition data or other biometric identifiers.
            </p>

            <h3 className={h3}>Pictures opened from another website</h3>
            <p className="mb-4">
              If you open an image from another website in the design editor (for example with the DesignIt browser extension), our server fetches that image from its web address so your browser can use it. We only pass it on to your browser and do not keep a copy.
            </p>

            <h3 className={h3}>Photos of other people</h3>
            <p className="mb-4">
              Please only use photos you have the right to use, and only try designs on photos of other people with their permission.
            </p>

            <h2 className={h2}>3. Designs You Submit to the Community</h2>
            <p className="mb-4">
              Submitting a design to the community gallery is optional. When you submit one, we receive and store:
            </p>
            <ul className={list}>
              <li>an image of the design on your canvas (whatever is on the canvas at the time, so check it before you submit);</li>
              <li>the design&apos;s name and the name you give as its designer;</li>
              <li>your email address.</li>
            </ul>
            <p className="mb-4">
              Submissions are stored with our database provider, Supabase. We review each design before it appears in the gallery. Approved designs are public, shown with the design&apos;s name and the designer&apos;s name you gave; your email address is not shown in the gallery.
            </p>
            <p className="mb-4">
              Your email address lets you find your submissions under My Designs. Please note that My Designs shows the designs submitted with an email address to anyone who enters that address. To have a submission removed, contact us at the address below.
            </p>

            <h2 className={h2}>4. Other Information We Collect</h2>
            <ul className={list}>
              <li><strong>Contact messages:</strong> if you use our contact form, we receive your name, email address and message. The message is delivered to us by email through our email provider, Resend.</li>
              <li><strong>Usage data:</strong> information about how the website is used, such as pages visited, time on the site, browser type, device type and approximate location derived from your IP address, collected through the analytics services described below.</li>
              <li><strong>Information stored in your browser:</strong> the website stores a few small items in your own browser, such as your cookie choice and, if you have submitted a design, your email address so My Designs can be filled in for you. You can clear these at any time in your browser settings.</li>
            </ul>

            <h2 className={h2}>5. Analytics</h2>
            <p className="mb-4">
              We use Google Analytics and Vercel Analytics to understand how visitors use the website, so we can improve it. These services collect usage data such as pages visited, device and browser information, and approximate location. They do not receive your photos or camera video. Google Analytics uses cookies; you can opt out with the{" "}
              <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noopener noreferrer" className={link}>Google Analytics opt-out browser add-on</a>.
            </p>

            <h2 className={h2}>6. Advertising and Google AdSense</h2>
            <p className="mb-4">
              We use Google AdSense to display ads, and Google Ads to measure our own advertising. Google, as a third-party vendor, uses cookies to serve ads based on your prior visits to our website or other websites.
            </p>
            <ul className={list}>
              <li>Google&apos;s use of advertising cookies enables it and its partners to serve ads to our users based on their visit to our sites and/or other sites on the Internet.</li>
              <li>You may opt out of personalised advertising in <a href="https://myadcenter.google.com/" target="_blank" rel="noopener noreferrer" className={link}>Google&apos;s My Ad Center</a>.</li>
              <li>You can also opt out of a third-party vendor&apos;s use of cookies for personalised advertising at <a href="https://optout.aboutads.info/" target="_blank" rel="noopener noreferrer" className={link}>www.aboutads.info</a>.</li>
            </ul>

            <h2 className={h2}>7. Cookies</h2>
            <p className="mb-4">
              We and our partners use cookies and similar technologies for analytics and advertising, as described above. When you first visit, you can accept or reject them in the cookie banner. You can also block or delete cookies in your browser settings; the design tools and try-on work without them.
            </p>

            <h2 className={h2}>8. How We Use Information</h2>
            <ul className={list}>
              <li>To provide and maintain the website and its tools</li>
              <li>To review and show designs submitted to the community gallery</li>
              <li>To answer messages you send us</li>
              <li>To understand how the website is used and improve it</li>
              <li>To show advertisements (see section 6)</li>
            </ul>
            <p className="mb-4">We do not sell your personal information.</p>

            <h2 className={h2}>9. Service Providers</h2>
            <p className="mb-4">
              We use a small number of service providers to run DesignIt: Vercel (hosting and analytics), Supabase (storing community submissions), Resend (delivering contact messages), Google (analytics and advertising) and jsDelivr (delivering some of the software the design tools run in your browser). They process information only to provide their services to us.
            </p>

            <h2 className={h2}>10. Keeping and Deleting Your Information</h2>
            <p className="mb-4">
              Your photos and camera video are never stored by us, so there is nothing of them to delete. Community submissions are kept until you ask us to remove them or we remove them. Contact messages are kept in our email for as long as needed to answer them. To ask what we hold about you, or to have it corrected or deleted, contact us at the address below.
            </p>

            <h2 className={h2}>11. Data Security</h2>
            <p className="mb-4">
              We take reasonable steps to protect the information we hold, and keeping photo processing on your own device means your photos are never exposed in transit or on our servers. No method of transmission over the Internet or electronic storage is completely secure, however, so we cannot guarantee absolute security.
            </p>

            <h2 className={h2}>12. Children&apos;s Privacy</h2>
            <p className="mb-4">
              Our service is not directed to anyone under the age of 13. We do not knowingly collect personal information from anyone under 13. If you believe a child has submitted information to us, please contact us and we will delete it.
            </p>

            <h2 className={h2}>13. Changes to This Privacy Policy</h2>
            <p className="mb-4">
              We may update this Privacy Policy from time to time. We will post the new version on this page and update the &quot;Last updated&quot; date above.
            </p>

            <h2 className={h2}>14. Contact Us</h2>
            <p className="mb-4">
              If you have any questions about this Privacy Policy or your photos, please contact us at:
              <br />
              <a href="mailto:support@idesignits.com" className={`${link} font-medium`}>support@idesignits.com</a>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
