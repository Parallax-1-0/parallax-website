# Build plan: new Parallax Fund landing page

*Start with the plain-language summary. Every phase then answers the same questions: What, How, Why, Tests, Done when, Needs first, Depends on, Risks and Status.*

## Plain-language summary

- **What we are building:** a new landing page that explains Parallax as you scroll. A logo breaks into a noisy market signal, the signal becomes a clear line, and that line leads through how we work, what we build and our three pods. It ends with the logo rebuilt beside "Interested? Let's talk."
- **Why:** the live page is one short screen. It says what Parallax does but does not show it. The new page is written for technology investors.
- **Where it stands (2026-12-29):** the whole page is built, checked and joined on this branch (phases 0 to 6). The tests on real devices (phase 7) are under way, and the launch is left. The live site has not changed.
- **How we keep the live site safe:** each section gets its own small branch, is tested there, and only then joins this branch. This branch reaches `main` once, at launch.
- **Not finished:**
  - Two fixes still need Moulik's own look: the pictures on an iPhone held sideways, and the page keeping up with VoiceOver, the Mac's built-in screen reader. The Contact email link has not been tried on the iPhone.
  - Firefox, real Android phones, Windows and tablets with a mouse are untested. Moulik accepted these as exceptions on 2026-12-29.
  - The mockup folder and the old site's unused files are still on this branch. Phase 8 deletes them.
- **What you need to decide or do:** see the next section.

## Decisions for the founders

| Decision | Recommendation | Needed before |
|---|---|---|
| May the pod names and their one-line descriptions be public? | **Decided 2026-12-28:** yes. Both founders approved these words. Frontier: "New technology while it is still early, from AI to robotics." Value macro: "Prices that have moved away from what the economy says they are worth." Social arbitrage: "Changes in what people talk about and buy, before results show them." | Phase 5 |
| Are the three candlestick captions right? | **Decided 2026-12-28:** Moulik kept the first and replaced the other two, because they did not lead into the next section. They now read "Up close, it is one day.", "On its own, it says little." and "A quarter holds many kinds of opportunity." | Phase 5 |
| Keep the separate contact page? | **Decided 2026-12-28:** no. Its form only opened the visitor's email app, which the new button does too. The old address leads to the new contact section. | Phase 1 |
| Which Android phone do we test on? | **Decided 2026-12-29:** none. Moulik chose to launch without a test on a real Android phone. | Phase 7 |
| Do we test in Firefox? | **Decided 2026-12-29:** no. It is not on this Mac, and Moulik does not want to download it. | Phase 7 |
| Who gives the final approval of the wording and the launch? | Both founders. | Phase 8 |

## Phases at a glance

| Phase | In one line | Status |
|---|---|---|
| 0 | Save the approved mockup and this plan | Done |
| 1 | Build the page frame: header, footer and shared code | Done |
| 2 | Opening: logo to signal and back | Done |
| 3 | How it works: six steps on a sideways track | Done |
| 4 | What we build: three cards that draw themselves | Done |
| 5 | Closing sequence: candlesticks, three pods, logo ending with the NVIDIA badge | Done |
| 6 | Solid arrow cursor | Done |
| 7 | Test the whole page on real devices | In progress |
| 8 | Launch | Planned |

- **Order:** Phase 7 is under way. Phase 8, the launch, comes last.
- **Review as you go:** each section is shown to Moulik before it joins this branch.

## Words used here

- **Branch:** a separate copy of the site's files where changes are safe until someone merges them.
- **Merge:** adding a branch's changes to another branch.
- **`main`:** the branch that visitors see. GitHub Pages, the service that hosts the site, puts any change to it live automatically.
- **Pinned:** the section stays still on screen while scrolling moves its drawing forward.
- **Hand-over:** one section starts from the last picture of the section before it, so the page never cuts.
- **Reduced motion:** a device setting for people who do not want animation. They get finished, still pictures.
- **WebGL:** the browser's way to draw thousands of points quickly. Only the opening uses it.

## Checks every section must pass

A section joins this branch only when all of these are true:

1. It matches the approved mockup side by side.
2. It works when scrolling down, back up, and when jumping with a menu link.
3. It works at 1440x860, 1920x1080, 1024x700 and 390x844, with no errors and no sideways scrolling.
4. With reduced motion, it shows a finished still picture and all its words.
5. With scripts turned off, its words can still be read.
6. Its links and buttons work with the keyboard, and text is easy to read against its background.
7. Its own code takes under 4 milliseconds a frame on a laptop. A smooth screen allows about 16.
8. Its words follow the content rules below.

## Content rules

- No claims about performance or returns.
- No details of our research methods.
- Made-up figures are labeled "Illustration only, not market data".
- NVIDIA's badge is used exactly as supplied, with its trademark line in the footer.

## Phases

### 0. Save the approved mockup and this plan
- **What:** the mockup's source, its checks and this plan, in one folder.
- **How:** copied only the approved version of each section. Earlier drafts stay on the private review page.
- **Why:** the mockup was in temporary storage, which can be cleared at any time.
- **Tests:** rebuilt the page from the saved files. It ran without errors at 1440x860 and 390x844, and both smoothness checks passed. The code review found three problems, now fixed: the contact links could not be reached with the Tab key, the last two sections were blank with scripts off, and the check scripts could time out without reporting it.
- **Done when:** the mockup can be rebuilt from this branch with one command.
- **Needs first:** nothing.
- **Depends on:** nothing.
- **Risks:** this folder would be public if it reached `main`. Phase 8 deletes it.
- **Status:** Done, 2026-12-28.

### 1. Build the page frame
- **What:** the parts every section shares: header and menu, footer, colors, fonts (kept in `assets/fonts/`, so the page asks no other server for anything) and the shared drawing loop.
- **How:** plain web files with no build step, as the live site uses today. Each section gets its own style file and script. Add a title, description and preview picture for shared links. Remove the light and dark switch, because the page itself moves from dark to light. Keep the live site's "Skip to content" link, which the mockup does not have.
- **Why:** with the frame in place, each section can be added and checked alone.
- **Tests:** the shared checks, plus the old contact address leads to the new contact section.
- **Done when:** the page opens with its header and footer, and empty places for the sections.
- **Needs first:** the decision on the contact page.
- **Depends on:** Phase 0.
- **Risks:** old links to the contact page could break. The forwarding page prevents that.
- **Status:** Done, 2026-12-28. Moulik approved it, and it was merged as 11f5ba8 after Codex reviewed it. At Moulik's request the header links only to Contact; the mockup also linked to "What we build" and "How it works". All 84 checks pass in Chrome on a Mac; run them with `node checks/check-page.mjs`. Safari, Firefox and phones are untested. Dropping the contact page was approved on 2026-12-28.

### 2. Opening
![The logo made of points, the noisy signal with a clear window, the line forming the logo, and the violet screen](stills/opening.jpg)

- **What:** the logo, made of points, breaks into a noisy signal. A window clears the noise, the clean line forms the logo again, and the screen turns violet.
- **How:** move the approved drawing code over, keep its timing, and give its settings readable names. The opening takes four screens of scrolling, so each stage has room to move smoothly. Scrolling back up rebuilds the logo.
- **Why:** it shows the idea behind Parallax, finding the signal in noise, before a visitor reads much.
- **Tests:** the shared checks and the opening smoothness check, which turns a mouse wheel through every stage. In one frame, the logo breaking apart may move at most 3% of its full movement, and every other stage at most 4%. The mockup's largest steps are 1.6% and 3.4%.
- **Done when:** it matches the mockup in both directions and a still picture appears if WebGL is missing.
- **Needs first:** nothing.
- **Depends on:** Phase 1.
- **Risks:** this is the heaviest drawing on the page. Older phones may need fewer points. It is also a long scroll before "How it works", so watch whether early readers leave.
- **Status:** Done, merged 2026-12-28.
  - **Matches the mockup:** every number sent to the graphics card is the same, scrolling down and up, at the four sizes. The header differs on purpose: it links only to Contact.
  - **Smooth:** the largest steps are 1.6% for the logo breaking apart and 3.1% for any other stage. Our own code takes about 1 millisecond a frame.
  - **Tested in:** Chrome and Safari on a Mac, and Safari in an iPhone simulator. All 215 checks passed at the merge; run them with `node checks/check-page.mjs`. Firefox and real phones are untested.
  - **Changed in phase 7:** on phones it takes one more screen of scrolling than the mockup, 4.7 instead of 3.7, and a mouse that only rests on the market no longer stops the clear window.
  - **Added after testing in Safari:** the points return if the browser takes WebGL away for a moment, iPhone Safari's own bars stay dark, the layout no longer switches while a small iPhone's toolbar shrinks, and the logo no longer covers a button on small iPhones.

### 3. How it works
![Six steps: read the market, map the connections, write the thesis, challenge it, execute, manage the position](stills/how-it-works.jpg)

- **What:** six steps on a sideways track, joined by one continuous line.
- **How:** move the approved code over and split each step's drawing into its own function, so one step can change without touching the others.
- **Why:** it is the clearest explanation of what the system does, one idea at a time.
- **Tests:** the shared checks and the smoothness check between "Map the connections" and "Write the thesis". The line may reverse direction at most twice. The mockup measures once.
- **Done when:** all six steps match the mockup and none feels rushed.
- **Needs first:** nothing.
- **Depends on:** Phase 1.
- **Risks:** it is the longest section, and phase 7 made it longer. If early readers skip it, shorten the scroll before cutting a step.
- **Status:** Done, merged 2026-12-28 as f8585ab.
  - **Matches the mockup:** every painting instruction is the same, scrolling down, scrolling up and jumping, at the four sizes and with reduced motion.
  - **Smooth:** the line reverses direction once between "Map the connections" and "Write the thesis", like the mockup. Our own code takes about 2 milliseconds a frame.
  - **Tested in:** Chrome and Safari on a Mac, and Safari in an iPhone simulator, upright and sideways. All 488 checks passed at the merge; run them with `node checks/check-page.mjs`. Firefox and real phones are untested.
  - **Different from the mockup on purpose:** in small windows where labels ran into each other or were cut off, the drawings use the stacked arrangement made for tall phones. On screens under 360 pixels wide, the headings shrink to fit, and under 350 the labels in steps 4 and 6 are slightly smaller. When a phone is turned sideways and back, the reader stays at the same step.
  - **Changed in phase 7, on screens too short to pin, such as a phone on its side:** each of the six pictures draws itself as it comes up. Before, they were finished, still pictures.
  - **Changed in phase 7, at Moulik's request:** the pictures draw much more slowly, above all in steps 3, 4 and 5. The section takes 12.3 screens of scrolling on a laptop (the mockup had 6.6) and 10.6 on a phone (5.6).

### 4. What we build
![Large drawings above three cards that fill in one by one](stills/what-we-build.jpg)

- **What:** three large drawings, each settling into its card: research engines, investment pipelines, and reasoning on the record.
- **How:** move the approved code over. The cards keep the live site's words and design.
- **Why:** the cards already explain the product well. The drawings add a picture without repeating the words.
- **Tests:** the shared checks, plus no large empty space above or below the finished cards.
- **Done when:** all three cards finish, and stay finished until the visitor scrolls back up.
- **Needs first:** nothing.
- **Depends on:** Phase 1.
- **Risks:** none beyond the shared checks.
- **Status:** Done, merged 2026-12-28 as 18709f1.
  - **Matches the mockup:** every line, shape and color is the same, scrolling down, scrolling up and jumping, at 11 screen sizes and with reduced motion.
  - **Smooth:** our own code takes about 1 millisecond a frame. Safari on a Mac and in the iPhone simulator kept 60 frames a second.
  - **Tested in:** Chrome and Safari on a Mac, and Safari in an iPhone simulator, upright and sideways. All 783 checks passed at the merge; run them with `node checks/check-page.mjs`. Firefox and real phones are untested.
  - **Different from the mockup on purpose:** on very large and very tall screens the big drawings grow, because about a quarter of the screen stayed empty under the cards. When the window changes size or a phone is turned, the reader stays at the same card.
  - **Changed in phase 7, at Moulik's request:** on phones each card draws over more scrolling, and takes at least 0.7 seconds.
  - **Changed in the shared code:** turning reduced motion on or off while the page is open now works in Chrome, for all sections. Before, Chrome never told the page about the change.

### 5. Closing sequence
![A day's price line becomes candlesticks, then three pods, then the logo](stills/closing.jpg)

- **What:** one day's price line becomes a quarter of candlesticks. Those split into the three pods: a robotic arm sorting blocks for Frontier, prices drifting from a trend line for Value macro, and a spreading crowd for Social arbitrage. The pods' pieces then build the logo beside "Interested? Let's talk.", with the NVIDIA Inception badge under the contact links.
- **How:** move all three sections over together, because each one starts from the last picture of the one before.
- **Why:** it shows where the system is pointed, and ends on a clear way to reach us.
- **Tests:** the shared checks, a frame-by-frame look at both hand-overs in both directions, a full cycle of the robotic arm with no jumps, and the Contact menu link landing on the finished logo.
- **Done when:** nothing jumps between the three sections, and the email links open a new message.
- **Needs first:** the decisions on the pod wording and the captions.
- **Depends on:** Phase 1.
- **Risks:** a change to one section can break the next. They are always tested together.
- **Status:** Done, merged 2026-12-28 as 42c7105.
  - **Matches the mockup:** the drawings and words are the same, scrolling down and up, at the common laptop and phone sizes, apart from the changes below.
  - **Smooth:** the picture is the same on both sides of each hand-over, and the arm runs a full cycle without a jump. Our own code takes about 1 millisecond a frame. Safari on a Mac and in the iPhone simulator kept 60 frames a second.
  - **Tested in:** Chrome and Safari on a Mac, and Safari in an iPhone simulator, upright and sideways. All 1,154 checks for the whole page passed before the merge; run them with `node checks/check-page.mjs`. Firefox and real phones are untested.
  - **Different from the mockup on purpose, approved by Moulik:** on tall screens the "Three pods" heading sits lower, closer to its pictures. Short screens do not pin the pictures: they scroll past, with all three captions together (since phase 7 they draw themselves there). During a very fast scroll the picture holds until the drawing catches up.
  - **Changed at Moulik's request:** on phones the three pictures are centered, and the robotic arm is about 40% larger. In the mockup they stood at the left. On touch screens, which have no pointer, Value macro and Social arbitrage move by themselves; with a mouse they move while pointed at.
  - **Small corrections:** on short screens the three groups of candlesticks shrink a little to stay clear of the heading, the logo is smaller on a phone on its side, and outlines no longer shift by a pixel where the pods hand over to the logo.
  - **Changed in phase 7:** the candlesticks change into the pods without a wait. Before, nothing moved for almost half a screen of scrolling, which looked like a freeze. On screens too short to pin, such as a phone on its side, the three pictures draw themselves as they come up, clear of the words.
  - **Fixed after Codex's review:** someone using the Tab key could land on a contact link that was not visible yet. The page now brings the finished logo and its words into view.

### 6. Solid arrow cursor
- **What:** a small solid arrow with depth, in place of the normal pointer.
- **How:** move the approved code over. It is off on touch screens and with reduced motion.
- **Why:** it repeats the logo's 3D shape in a small, useful way.
- **Tests:** the shared checks, plus the tip points exactly where the real pointer does, and text fields keep the normal cursor.
- **Done when:** it never lags, sticks or disappears.
- **Needs first:** nothing.
- **Depends on:** Phase 1.
- **Risks:** some visitors dislike custom cursors. It can be removed without touching anything else. If the page ever freezes for a moment, a drawn pointer freezes with it.
- **Status:** Done, merged 2026-12-29 as 966ef65.
  - **Matches the mockup:** the shapes, colors and place are the same at every spot compared, at three window sizes, while moving, pressing and letting go.
  - **Exact:** the tip is where the real pointer is within the same movement, so it is never a frame late.
  - **Different from the mockup on purpose, approved by Moulik:** the normal pointer shows behind the right-click menu, where the mockup's arrow stayed stuck, and outside the window while a button is held down, where the mockup showed no pointer at all. Zooming in with two fingers does not enlarge the arrow. With reduced motion it is off, as this plan says; the mockup drew a calmer arrow.
  - **Left out:** the mockup's switcher between cursors, and its rule for charts, which no section used.
  - **Corrected on the way:** the outlined "How it works" button in the opening stays outlined when pointed at, as in the mockup. It filled with violet.
  - **Changed in "What we build":** one line that marks a finished card, so the arrow turns around the middle of that card.
  - **Tested in:** Chrome and Safari on a Mac. Our own code takes at most about 2 milliseconds a frame with the mouse moving, and Safari kept about 60 frames a second. All 1,231 checks for the whole page passed at the merge; run them with `node checks/check-page.mjs`. Firefox and Windows are untested.

### 7. Test the whole page on real devices
![The page on a phone](stills/phone.jpg)

- **What:** the complete page in Safari and Chrome on a Mac and in Safari on an iPhone, with a slow connection, the keyboard and a screen reader. Firefox and a real Android phone were planned too, and left out by Moulik's decision.
- **How:** go through the page on each device in both directions, and record what fails. Then fix it and test again.
- **Why:** before this phase the page had been tested only in Chrome and Safari on one Mac, and in Safari in an iPhone simulator. A simulator does not show how fast a real phone draws.
- **Tests:** the shared checks on each device, plus loading on a slow connection and reading the page with a screen reader.
- **Done when:** every device passes, or a founder accepts a named exception.
- **Needs first:** an iPhone, and Moulik's time for the tests by hand.
- **Depends on:** Phases 2 to 6.
- **Risks:** older phones may draw the opening slowly and need fewer points. A fault that only Firefox, Android or Windows shows would first be seen by visitors.
- **Status:** In progress, 2026-12-29.
  - **Real iPhone (440 pixels wide, Safari):** Moulik scrolled the whole page down and back up three times. It kept about 60 frames a second, with no errors. Some movements still felt choppy or too fast, because each frame moved the picture too far. After the fixes below, Moulik approved the speed. Held sideways, the page showed still pictures instead of animations; that is fixed below and still needs a look on the iPhone.
  - **Safari on a Mac, by hand:** Moulik scrolled the page and found that the market picture stopped and that steps 3 to 5 of "How it works" went too fast. After the fixes, Moulik approved the speed. Pointing at and clicking the buttons with a real mouse works.
  - **VoiceOver on a Mac, by hand:** everything is read, but the page fell behind the voice as Moulik went on. That is fixed below and still needs another listen.
  - **Chrome and Safari on a Mac, automatic:** every word shows while scrolling down and up, the five links land in the right place, and both keep 60 frames a second. Safari was also tested with the page opened as a file. These Safari runs were made before the fixes below. All 1,259 checks pass in Chrome with the fixes; run them with `node checks/check-page.mjs`.
  - **Simulated only:** Safari in an iPhone 17 simulator, and Chrome at two Android screen sizes with the processor slowed 4 and 6 times. Both pass. Neither counts as a real phone.
  - **Slow connection:** on slow 3G the first words show after about 1.5 seconds, and the whole page is about 207 KB. Contact pressed before the page has finished loading still leads to the contact section. If a script or the fonts do not arrive, the words can still be read.
  - **Keyboard and screen reader structure:** every link and button can be reached, is visible and shows a ring when selected, at three screen sizes and with reduced motion. The list of names that Chrome gives to screen readers is complete at every place on the page.
  - **Fixed, slow connection:** the headline ran past the right edge of a laptop screen until all three fonts had arrived. It is now measured as each font arrives. Tested in Chrome and Safari.
  - **Fixed, scrolling:**
    - After a flick of the finger the drawings now glide, as they already did for a mouse wheel.
    - When the reader turns around, the drawings turn within 0.1 seconds. They used to go on the old way for 0.15 seconds.
    - In "How it works" the pictures have a top speed. After one flick, steps 3 to 5 take 2.0 to 2.4 seconds to draw, instead of less than one.
    - The changes to single sections are listed under phases 2 to 5.
  - **Fixed, iPhone held sideways:** there is no room to pin a picture beside its words, so the page showed nine finished, still pictures. Now each one draws itself while it scrolls into view, over about two seconds at least, and plays backward on the way back. Small iPhones and very low windows get the same. With reduced motion they stay still.
  - **Fixed, screen readers:** a pinned section shows its words one after the other in the same place, so a screen reader thought they were all on the screen and never scrolled. 53 of 78 texts were read while the page showed something else. Now each text has a place in the page where it shows, and going to it brings up its picture. In Safari on a Mac, all 74 texts tested match, going down and back up.
  - **Fixed after Codex's review:** a tap on the market moves the clear window again, and after a very fast flick the drawings no longer run past the page and come back. Both faults came from this phase's own changes.
  - **Longer page:** the page is now 27.5 screens long on a laptop (21.8 before this phase) and 25 on a phone (19.1).
  - **Known limit:** on phones, a screen reader can read a card in "What we build" a moment before its drawing is finished and its words show.
  - **Not finished:** Moulik's second look at the iPhone held sideways and at VoiceOver, and the Contact email link on the iPhone.
  - **Exceptions accepted by Moulik, 2026-12-29:** Firefox, a real Android phone, Windows, and a tablet with a mouse are untested.

### 8. Launch
- **What:** the new page replaces the live site.
- **How:** delete the mockup folder, old scripts and unused styles from this branch. Open one pull request to `main`. A founder merges it with a merge commit, which keeps the credit for every commit, and GitHub Pages puts it live. If something is wrong, undo that one merge.
- **Why:** a single merge means visitors never see a half-built page, and going back takes one step.
- **Tests:** both founders read every word on the page. After the merge, check the live address, the padlock, the old contact link, the email links and how a shared link looks.
- **Done when:** the live site passes those checks on a laptop and a phone.
- **Needs first:** both founders' approval.
- **Depends on:** Phase 7.
- **Risks:** `CNAME` holds the site's web address. Deleting it by mistake takes the address offline.
- **Status:** Planned.

## History

- **2026-12-29, fourth version:** phase 6 is done and phase 7 has started. Moulik left Firefox, real Android phones, Windows and tablets with a mouse out of phase 7. Moulik's own tests on an iPhone and a Mac led to slower drawings, a longer page, moving pictures on a phone held sideways, and a page that keeps up with a screen reader.
- **2026-12-28, third version:** phases 1 to 5 are done, so the summary, the decisions and phases 7 and 8 now describe the built page instead of the mockup. Two fixes outside the phases also joined: resizing the window keeps the reader's place in "How it works" (14187f0), and the fonts are kept in the site so a slow Google Fonts cannot freeze the page (763a900).
- **2026-12-28, second version:** three changes from Moulik. The NVIDIA badge moved from its own strip to the contact section. Frontier's picture became a moving robotic arm, because the old bars looked too much like Value macro's. The opening was retimed because it felt choppy: some stages finished in two or three clicks of a mouse wheel. The largest step in one frame fell from 10.1% to 3.4%.
- **2026-12-28:** first version. The approved drawings are kept and moved over, not rewritten, because their timing was already corrected several times. The frame around them is rebuilt.
