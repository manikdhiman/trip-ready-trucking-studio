# HighwayX trucking workspace

## Build
- Replace the template home screen with HighwayX’s sign-in and demo workspace, using blue-and-white styling and realistic local sample data only.
- Provide separate driver and admin entry points. The driver experience uses a compact phone-oriented bottom navigation; the admin experience uses a desktop sidebar and responsive content.
- Implement the driver home, load tabs and lists, trip detail workflow, route, dispatch chat, trip instructions, driver profile, and document uploads.
- Implement admin dashboard metrics and location/ETA panel, trip management, driver list/detail, media library, reports/export controls, messages/instructions, and activity history.
- Make key controls interactive with local React state: navigation, tabs, trip selection, sample upload completion, trip-start eligibility, messages, filters, and CSV downloads. No backend, real authentication, or persistent storage.

## Design
- Create a focused HighwayX design system in `src/styles.css` with semantic blue, white, and neutral tokens, readable typography, and shared app-specific styling.
- Use existing UI components and icons, with responsive layouts that remain usable on phone and desktop.
- Supply unique page metadata for the home route.

## Technical details
- Keep the app on `/` and implement screen changes as in-app state; add small data and UI modules only where they keep the screen code clear.
- Keep demo data and workflows browser-only. Login is a visual/demo entry form, not real authentication.
- Add or update the routing test if needed, verify key driver/admin interactions in the running preview, inspect build/runtime logs, and commit the finished changes.
