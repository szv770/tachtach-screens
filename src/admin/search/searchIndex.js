// Global-search index + matcher. Pure (no React/DOM) so it can be unit-tested.
//
// Static "Settings & features" entries describe what exists in the admin today:
//   section  - /admin/<section> that holds it (role-filtered with canOpenSection)
//   anchor   - element id to scroll to (added where cheap)
//   match    - fallback: visible text near the control; jump.js finds it in the DOM
// Keep this in step with docs/claude/ADMIN_FEATURE_MAP.md when a setting is added or moved.
import { canOpenSection } from '../../shared/permissions.js';
import { areaOfSection, areaInfo, sectionInfo } from '../nav.js';
import { TOPICS, GLOSSARY } from '../help/helpContent.js';
import { status as announcementStatus } from '../../shared/announcements.js';
import { postSearchText, postStatus, kindOf, KIND_LABEL } from '../../shared/postList.js';
import { hasLine } from '../../shared/liveLine.js';
import { slideLabel, announcementTitle, formatTime12 } from './labels.js';

const S = (section, title, keywords, extra = {}) => ({ section, title, keywords, ...extra });
/** About the box itself (disk, updates): not in the cloud version. */
const notInCloud = (list) => list.filter((x) => !(hasLine() && x.box));

export const SETTINGS_INDEX = notInCloud([
  // Look & Settings > Look. `anchor` = the id of the closed Collapsible (jump opens it); `match` = text inside to flash.
  S('themes', 'Screen theme (light / dark colours)', 'colours colors dark light look appearance swatch family', { anchor: 'look-theme' }),
  S('themes', 'Automatic day / night theme (two themes + switch times)', 'auto automatic dark light sunrise sunset shkia netz alos tzeis switch zmanim', { anchor: 'look-theme', match: 'Switch light' }),
  S('themes', 'Custom accent colour', 'colours colors primary custom palette highlight gold', { anchor: 'look-custom-theme' }),
  S('style', 'Screen fonts (Hebrew, English, numerals, Torah text)', 'typography typeface rubik manrope roles font family', { anchor: 'style-fonts' }),
  S('style', 'Hebrew size (text scale)', 'bigger smaller scale text size', { anchor: 'style-hebrew-size' }),
  S('style', 'Message & takeover font style', 'announcement fonts editorial modern classic', { anchor: 'style-announce-fonts' }),
  S('style', 'Upload or delete a font', 'custom font ttf otf woff upload remove', { anchor: 'style-upload' }),
  S('layout', 'Screen orientation (landscape / portrait)', 'rotate vertical horizontal 9:16 tv layout', { anchor: 'look-orientation' }),
  S('layout', 'Portrait layout (compact / scrollable)', 'vertical stack fit', { anchor: 'look-orientation', match: 'Portrait layout' }),
  S('layout', 'Side rail position (left / right)', 'rail sidebar clock position side location column', { anchor: 'look-side-rail' }),
  S('layout', 'Zmanim page layout', 'board arc tiles sun times', { anchor: 'look-zmanim-layout' }),
  S('layout', 'Schedule page layout', 'timeline list now next', { anchor: 'look-schedule-layout' }),
  S('layout', 'Weather page (turn on / off)', 'weather slide rotation page forecast', { anchor: 'look-weather-page' }),
  S('logo', 'Credit line', 'powered by footer credit text size position', { anchor: 'set-credit-line' }),
  S('logo', 'Logo (upload, look, size, position)', 'logo upload image brand blend plate svg', { anchor: 'look-logo' }),
  S('motion', 'Motion (smooth / minimal / lively)', 'animation transitions speed', { anchor: 'look-motion' }),
  S('motion', 'Long text: scroll or pages, reading speed (also the Daily Story reading time)', 'daily story reading pace hayom yom sicha sichos letter scroll auto-scroll pages long text reading speed wpm slow fast', { anchor: 'look-long-text' }),
  S('motion', 'Graphics (rich / subtle / off)', 'icons drawings patterns decoration', { anchor: 'look-graphics' }),
  // Look & Settings > Screen setup
  S('location', 'Location (zip code)', 'zip postal code city place zmanim chabad location id', { anchor: 'settings-location', match: 'Zip code' }),
  S('location', 'Show location as (place name on the screen)', 'city name display custom blank automatic place title', { anchor: 'settings-location', match: 'Show location as' }),
  S('location', 'Chabad location ID', 'candle lighting chabad.org id', { anchor: 'settings-location', match: 'Chabad location ID' }),
  S('location', 'Time zone', 'timezone clock hours', { anchor: 'settings-location', match: 'Time zone' }),
  S('location', 'Candle lighting (minutes before sunset)', 'candles shabbos yom tov 18 20 30 40 minutes sunset hadlakas neiros halacha', { anchor: 'settings-candles', match: 'Candle lighting' }),
  S('location', 'Calculated times (latitude, longitude, height above sea level)', 'coordinates lat lon elevation altitude sun sunrise sunset local data', { anchor: 'settings-calculated', match: 'Calculated times' }),
  S('location', 'Weather for a different place (own zip code)', 'weather zip different place', { anchor: 'set-weather', match: 'Use a different place' }),
  S('location', 'Weather readout in the side rail (keep the page, hide the readout)', 'weather rail readout hide temperature', { anchor: 'set-weather', match: 'Also show it in the side rail' }),
  S('location', 'Weather in the side rail (temperature, units, test)', 'temperature units fahrenheit celsius forecast rail readout', { anchor: 'set-weather' }),
  S('shows', 'What shows in the side rail (clock, date, parsha, omer, side notes)', 'visibility hide show toggle', { anchor: 'set-visibility' }),
  S('shows', 'Hide the up-next card', 'up next card off hide remove rail schedule', { anchor: 'set-visibility', match: 'Up-next card' }),
  S('shows', 'Side notes at once and how fast they change', 'side notes pinned notes how many rotate seconds rail', { anchor: 'look-side-notes' }),
  S('shows', 'Up-next card minutes', 'upcoming next schedule reminder rail', { anchor: 'look-up-next' }),
  S('shows', 'Post button style', 'plus new post sheet classic four cards quick message announcement banner takeover', { anchor: 'set-post-button' }),
  S('shows', 'Daily study slide language and items', 'limudim chitas rambam chumash tehillim tanya hebrew english both', { anchor: 'set-daily-study-slide' }),
  S('shows', 'Hayom Yom language', 'hebrew english both', { anchor: 'set-hayom-yom-language' }),
  S('schedule-display', 'Schedule layout (whole day / timeline / focus / auto-rotate)', 'full day two columns scroll timeline focus rotate timetable mode', { anchor: 'set-schedule-display', match: 'Layout' }),
  S('schedule-display', 'Schedule Hebrew names (show / English only)', 'hebrew english language names', { anchor: 'set-schedule-display', match: 'Hebrew names' }),
  S('schedule-display', 'Two schedules in one day (Track A / B)', 'dual track switch time morning afternoon', { anchor: 'set-dual-track-schedule' }),
  // Look & Settings > System
  S('ai', 'Connect an AI (Claude, MCP)', 'ai claude mcp connector assistant key chatgpt', { anchor: 'ai-new' }),
  S('security', 'Trusted devices (2-step)', 'security remember device forget totp', { anchor: 'set-security' }),
  S('health', 'System health (is everything working?)', 'health check status online offline screen connected zmanim fresh stale disk space storage clock time fix errors feeds albums certificate poppler pdf backups uptime', { match: 'System health' }),
  S('health', 'Is the screen online? (last seen)', 'online offline connected tv last seen reconnect', { match: hasLine() ? 'Your TVs' : 'Screen connected' }),
  // admin-only: `needs` = the section whose access decides who sees this result (Team is admin-only)
  S('health', 'Update the screen software (Software update)', 'update upgrade new version latest code pi raspberry run update.sh roll back rollback previous version restart', { anchor: 'update-card', match: 'Software update', needs: 'team', box: true }),
  S('health', 'Live link (share a view-only copy of the screen)', 'live live link share screen watch view public link phone word', { anchor: 'live-card', match: 'Live link', needs: 'team' }),
  S('health', 'Disk space left', 'storage full space uploads size clear cleanup', { match: 'Disk space', box: true }),
  S('history', 'Recent changes and Undo (who changed what)', 'history undo log activity revert restore mistake who changed deleted edited paused', { match: 'Recent changes' }),
  S('screens', 'Connect a screen (new TV or stick)', 'connect pair add tv stick qr code onn hallway second screen', { match: 'Connect a screen' }),
  S('screens', 'My TVs: on or off, rename, disconnect', 'screens list online offline last seen rename disconnect remove replace', { match: 'Every TV' }),
  S('this-screen', 'Name of the school', 'site name school title sidebar home screen name', { anchor: 'look-site-name' }),
  S('this-screen', 'Storage cleanup', 'disk space delete old uploads cache', { anchor: 'set-storage', box: true }),
  // Look & Settings > Team
  S('team', 'Invite someone', 'add person editor admin invite link new user', { match: 'Invite' }),
  S('team', 'People who can sign in', 'team users roles admin editor remove sign-in link', { match: 'People' }),
  // Everyone
  S('account', 'My account', 'name profile password change 2-step totp authenticator', { match: 'Password' }),
  S('account', 'Alerts on this phone', 'push notifications offline screen zmanim out of date', { match: 'Alerts' }),
  S('account', 'Light / dark appearance', 'theme dark mode light mode system', { match: 'Appearance' }),
  // Screen
  S('slides', 'Slides: turn on / off, reorder, duration', 'rotation slideshow seconds enable disable drag order', { match: 'Slides' }),
  S('slides', 'New slide (pick a type, then its options)', 'add create web page image photos album video feed message weather built-in zmanim', { slide: { kind: 'new' } }),
  // Each slide's own options: the pencil popup on its row.
  S('slides', 'Slide name and seconds on screen (any slide, pencil)', 'rename seconds duration how long stay time on screen pencil edit slide more settings', { match: 'Slides' }),
  S('slides', 'Zmanim slide: which times to show', 'zmanim visible list hide times pencil edit slide', { slide: { kind: 'edit', type: 'ZMANIM' } }),
  S('slides', 'Study slide: language and which studies', 'limudim chitas rambam tanya hebrew english both pencil edit slide', { slide: { kind: 'edit', type: 'LIMUDIM' } }),
  S('slides', 'Hayom Yom slide: language', 'hebrew english both pencil edit slide', { slide: { kind: 'edit', type: 'HAYOM_YOM' } }),
  S('slides', 'Weather slide: units and rail readout', 'temperature fahrenheit celsius pencil edit slide', { slide: { kind: 'edit', type: 'WEATHER' } }),
  S('slides', 'Web page slide: address, reload, size, check', 'website url charidy embed reload zoom save check pencil edit slide', { slide: { kind: 'edit', type: 'WEB_PAGE' } }),
  S('slides', 'Image slide: fit and edge look', 'picture fit fill stretch blur gradient pencil edit slide', { slide: { kind: 'edit', type: 'IMAGE_SLIDE' } }),
  S('slides', 'Google Photos slide: layout and timing', 'album collage carousel seconds per photo pencil edit slide', { slide: { kind: 'edit', type: 'GOOGLE_PHOTOS_SLIDE' } }),
  S('slides', 'News feed slide: item and look', 'rss classic grand sleek pencil edit slide', { slide: { kind: 'edit', type: 'RSS_SLIDE' } }),
  S('slides', 'PDF slide: seconds per page and fit', 'pdf pages document flyer upload pencil edit slide', { slide: { kind: 'edit', type: 'PDF_SLIDE' } }),
  S('slides', 'Mivtzah live screen address', 'embed mivtzah url pencil edit slide', { slide: { kind: 'edit', type: 'MIVTZAH_LIVE_EMBED' } }),
  S('slides', 'Schedule slide: seconds on screen and name', 'timetable seder seconds duration pencil edit slide more settings', { slide: { kind: 'edit', type: 'SCHEDULE' } }),
  S('slides', 'Daily Word slide: seconds on screen and name', 'yiddish word seconds duration pencil edit slide more settings', { slide: { kind: 'edit', type: 'DAILY_WORD' } }),
  S('images', 'Upload an image, GIF or video', 'photo picture gif media library upload file', { tab: 'library', anchor: 'media-upload' }),
  S('images', 'Best picture size for this screen (recommended resolution)', 'resolution size pixels 4k 1080p 3840 1920 portrait landscape aspect ratio safe edges', { tab: 'library', anchor: 'media-size' }),
  S('images', 'Media library: add to screen, delete an upload', 'uploaded pictures videos remove delete add slide grid', { tab: 'library', match: 'Your uploads' }),
  S('images', 'Google Photos album (connect, sync, remove)', 'photos album connect sync shared link', { tab: 'photos', anchor: 'media-photos-connect' }),
  S('images', 'Google Photos album settings (display mode, seconds, order, max photos)', 'collage carousel ken burns refresh interval album settings', { tab: 'photos', match: 'Connected albums' }),
  S('images', 'Web page (show a website on the screen)', 'website url iframe charidy embed save check frame fundraiser', { tab: 'web', anchor: 'media-web-add' }),
  S('images', 'Web page reload and zoom', 'refresh reload seconds page size zoom', { tab: 'web', match: 'Your web pages' }),
  S('images', 'News feeds (RSS)', 'rss news feed refresh add feed preview mapping sync', { tab: 'feeds', anchor: 'media-feed-add' }),
  S('daily-word', 'Daily Word', 'yiddish word archive coming up import', { match: 'Daily Word' }),
  S('daily-word', 'Today\'s word / story: show a different one, choose, write one just for today, hide, back to automatic', 'daily word story today change different random hide skip automatic one-off picks from unshown', { match: 'picks from' }),
  S('daily-story', 'Daily Story', 'story thought vort mashal inspiration archive coming up pin import', { match: 'Daily Story' }),
  S('slides', 'Daily Story slide: seconds on screen and name', 'story thought seconds duration pencil edit slide more settings', { slide: { kind: 'edit', type: 'DAILY_STORY' } }),
  S('slides', 'Daily Letter slide: seconds on screen (automatic) and name', 'letter rebbe typed typewriter seconds duration automatic pencil edit slide more settings', { slide: { kind: 'edit', type: 'DAILY_LETTER' } }),
  S('averages', 'Test Averages (Gemoro and Girsa test scores, leaderboard)', 'test averages scores marks grades gemoro girsa gemara leaderboard top most improved prize csv google sheet paste import students', { match: 'On the screen' }),
  S('averages', 'Import test scores (paste, CSV, Google Sheet)', 'import paste csv spreadsheet google sheet link sync template scores students', { match: 'Add scores' }),
  S('shiurim', 'Shiurim (rebbeim, weekly shiurim, where and when)', 'shiurim shiur rebbe rabbi rav teacher gemara halacha chassidus where room beis medrash weekly schedule link', { match: 'On the screen' }),
  S('shiurim', "Cancel or move today's shiur", 'shiur cancel cancelled today move moved time room instant rebbe sick absent', { match: 'Today ·' }),
  S('shiurim', 'Guest speaker (announce a speaker ahead)', 'guest speaker visiting rabbi lecture farbrengen announce topic photo bio qr link banner takeover days before', { match: 'Guest speakers' }),
  S('shiurim', 'Rebbeim list and photos', 'people rebbeim rebbe photo picture add remove order', { match: 'People' }),
  S('shiurim', 'Import shiurim (paste, spreadsheet, Claude)', 'shiurim import spreadsheet excel xlsx csv paste pdf photo claude prompt copy as text', { match: 'Import' }),
  S('shiurim', 'Shiurim: what shows, language, photos, cancelled, finished', 'shiurim view today week by rebbe by day language photos place cancelled finished fade hide schedule name live link', { anchor: 'shiurim-what' }),
  S('shiurim', 'Guest speakers: days ahead, bio, QR', 'guest speaker days ahead lead after talk minutes bio qr', { anchor: 'shiurim-guests' }),
  S('slides', 'Shiurim and guest speaker slides: seconds on screen', 'shiurim guest speaker seconds duration pencil edit slide more settings', { slide: { kind: 'edit', type: 'SHIURIM' } }),
  S('occasions', 'Occasions countdown (Yud-Tes Kislev, Rosh Chodesh, Yom Tov, school events)', 'occasion occasions countdown count down chassidic yom tov rosh chodesh kislev yud tes 19 kislev chanukah pesach purim dinner siyum trip days left hebrew date', { match: 'On the screen' }),
  S('occasions', 'Add an occasion (Hebrew date or regular date)', 'add occasion new event dinner siyum trip hebrew date regular date once yearly adar leap 30th', { match: 'Coming up' }),
  S('occasions', 'Explanation (vort) with a source, Claude prompt', 'explanation vort source sefer claude prompt sources not sure story', { match: 'Coming up' }),
  S('occasions', 'Countdown: when it begins (shkia, tzeis, candle lighting, a time)', 'begins shkia sunset tzeis nightfall candle lighting time midnight approximate fallback', { anchor: 'occ-look' }),
  S('occasions', 'Countdown: rail card, banner, takeover', 'rail card banner takeover days before countdown occasion', { anchor: 'occ-extras' }),
  S('occasions', 'Countdown: preview at a moment', 'preview countdown last hour at zero the day tomorrow 30 days', { anchor: 'occ-preview' }),
  S('slides', 'Countdown slide: seconds on screen', 'countdown occasion seconds duration pencil edit slide more settings', { slide: { kind: 'edit', type: 'OCCASION' } }),
  S('menu', 'Menu (meals: breakfast, lunch, dinner)', 'menu meals food lunch dinner breakfast kitchen dishes dairy meat parve allergy tags seudah friday night shabbos meal', { match: 'On the screen' }),
  S('menu', 'Change today\'s menu', 'menu today change dish hide swap no meals trip lunch dinner instant', { match: 'Today ·' }),
  S('menu', 'Import the menu (spreadsheet, paste, Claude)', 'menu import spreadsheet excel xlsx csv paste pdf photo claude prompt kitchen', { match: 'Import the kitchen' }),
  S('menu', 'When the Menu shows (all the time, around meals, set hours)', 'menu schedule when show hours meal times lead minutes', { match: 'When it shows' }),
  S('menu', 'Menu rotation (2 to 4 week cycle)', 'menu rotation cycle weeks week 1 2 3 4 repeat', { anchor: 'menu-rotation' }),
  S('menu', 'Menu: Shabbos meals, tags and footer line', 'menu shabbos meals friday night seudah shlishis tags allergy footer disclaimer ask the kitchen', { anchor: 'menu-what' }),
  S('menu', 'Menu: meal names, days and times', 'menu meal types rename add remove breakfast lunch dinner times', { anchor: 'menu-meals' }),
  S('slides', 'Menu slide: seconds on screen and name', 'menu seconds duration pencil edit slide more settings', { slide: { kind: 'edit', type: 'MENU' } }),
  S('shabbos', 'Shabbos page (Good Shabbos on Friday, Shavua Tov on Motzei Shabbos)', 'shabbos shabbat friday erev candle lighting candles countdown parsha good shabbos shavua tov motzei reminders mivtza mivtzoim', { match: 'The two pages' }),
  S('shabbos', 'During Shabbos: keep rotating, Good Shabbos sign, or screen off', 'shabbos yom tov screen off blank sign still candle lighting nightfall tzeis freeze', { anchor: 'shabbos-during' }),
  S('shabbos', 'Friday and Motzei Shabbos reminder lines', 'reminders mivtza mivtzoim candles tzedakah tefillin lines', { anchor: 'shabbos-reminders-erev' }),
  S('roster', 'Bochurim list (names and Hebrew birthdays)', 'roster students boys people names list add remove edit chazan', { match: 'Bochurim' }),
  S('roster', 'Birthdays (Hebrew birthday slide)', 'birthday bday mazel tov happy hebrew date shabbos thursday sunday', { match: 'Birthdays right now' }),
  S('roster', 'Import bochurim from Excel / CSV', 'spreadsheet excel xlsx csv paste import upload names birthdays', { match: 'Import from a spreadsheet' }),
  S('chazan', 'Chazan rotation (who leads Shacharis, Mincha, Maariv)', 'chazan chazanim davening leader rotation turn shacharis mincha maariv who leads next', { match: 'Rotation order' }),
  S('chazan', 'Swap a chazan for one davening', 'swap replace switch change chazan today tomorrow cover', { match: 'Today' }),
  S('chazan', 'Mark a chazan away (and back)', 'away vacation home sick skip back rejoin dates', { match: 'Rotation order' }),
  S('chazan', 'Chazan settings (days, Shabbos, fill rule, names)', 'weekdays friday shabbos rosh chodesh yom tov grid fill rule swapped out names schedule rail', { anchor: 'chazan-settings' }),
  S('chazan', 'Chazan forecast (next 14 days)', 'forecast upcoming next days calendar who is next', { anchor: 'chazan-forecast' }),
  // Schedule
  S('schedule', 'Weekly schedule (the base week that repeats)', 'timetable base year week sunday monday blocks entries times', { anchor: 'sched-week' }),
  S('schedule', 'Build my year schedule (step-by-step wizard)', 'wizard guided first create make new base weekly year rebuild start setup', { anchor: 'sched-week' }),
  S('schedule', 'Rebuild the weekly schedule with the wizard', 'rebuild redo start over wizard base weekly', { anchor: 'sched-week', match: 'Rebuild with wizard' }),
  S('schedule', 'Edit or add a schedule block (name, time, category, days)', 'entry item shacharis seder lunch mincha maariv time edit add block change', { anchor: 'sched-week' }),
  S('schedule', 'Copy this day to other days', 'duplicate copy friday sunday same as day', { anchor: 'sched-week', match: 'Copy' }),
  S('schedule', 'Change one day (tomorrow, Shabbos, Yom Tov, a trip)', 'by date override one date special schedule tomorrow', { anchor: 'sched-by-date' }),
  S('schedule', 'Paste / import a schedule (with Claude or AI)', 'ai prompt import paste copy claude weekly dates text upload', { anchor: 'sched-import' }),
  S('schedule', 'Saved schedules (switch week, Auto-backup)', 'templates saved week regular summer backup undo load switch', { anchor: 'sched-saved' }),
  S('schedule', 'Groups (grades with different times, e.g. Aleph / Bais / Gimmel)', 'groups grades classes aleph bais beis gimmel shiur different times earlier later night seder dorm lights out preset', { anchor: 'sched-groups' }),
  S('schedule', 'Set group times on a block (three dots menu)', 'group times different earlier later only for these groups block menu dots more options aleph bais gimmel', { anchor: 'sched-week' }),
  S('schedule', 'Schedule categories (colour, icon, default reminder)', 'category davening learning meals colour color icon default alert reminder', { anchor: 'sched-categories' }),
  S('schedule', 'Attention stages (get moving, just started, in session)', 'seder countdown takeover just started in session badge before start minutes alert', { anchor: 'sched-categories', match: 'Attention stages' }),
  S('schedule', 'Countdown before a block starts (alert minutes)', 'alert before countdown takeover slide reminder minutes get moving', { anchor: 'sched-week' }),
  S('custom-days', 'Custom days', 'special dates yahrtzeit holiday hebrew date mark', { match: 'Custom' }),
  // Announce
  S('announcements', 'Banner: still or scrolling, and speed (default for all banners)', 'ticker scroll scrolling still marquee speed slow fast movement', { tab: 'posts', anchor: 'announce-banner-settings' }),
  S('announcements', 'Quick messages (saved templates with blanks)', 'template quick message call home menahel bochur office blank fill reply saved personal shared', { tab: 'quick', match: 'My templates' }),
  S('announcements', 'New quick message template', 'add create template blank name person place day time my templates shared', { tab: 'quick', match: 'New quick message' }),
  S('announcements', 'Saved letters library (post a letter again)', 'letter sicha saved library repost again igros kodesh', { tab: 'letters', match: 'Letters and sicha' }),
  S('announcements', 'New letter or sicha (paste the whole letter, or fill from an AI chat)', 'letter sicha paste whole split ai prompt json claude chatgpt copy prompt pages preview', { tab: 'letters', match: 'New letter' }),
  S('announcements', 'Kiddush Levana (automatic): on/off, 3 or 7 days, end rule, this month', 'kiddush levana lvanah moon molad sanctification new moon banner window halfway chatzi chodesh tisha bav automatic', { tab: 'posts', anchor: 'announce-kiddush-levana' }),
  S('announcements', 'Archive: delete old announcements after days', 'auto delete archived history ended keep days', { tab: 'posts', anchor: 'announce-posting-options', needs: 'settings' }),
  S('announcements', 'Posting options: where new message slides go, start as draft, default length and seconds, show ended posts', 'insert start end top bottom rotation order draft default expiry length hours seconds duration ended hide show posting defaults', { tab: 'posts', anchor: 'announce-posting-options', needs: 'settings' }),
  S('announcements', 'Find a post (search, Live / Scheduled / Paused / Drafts / Ended, kind, mine, date)', 'find lost message where is my post filter search status mine everyone ended draft restore repost again', { tab: 'posts', match: 'Announcements' }),
  S('announcements', 'Announcements (slide, banner, side note, takeover)', 'message post live scheduled drafts paused', { match: 'Announcements' }),
]);

export const QUICK_ACTIONS = notInCloud([
  { id: 'qa-new', title: 'New announcement', keywords: 'post message add create slide', action: { type: 'new', kind: 'slide' }, icon: 'message', needs: 'announcements' },
  { id: 'qa-quick', title: 'Quick message', keywords: 'post big words fast two taps call home', action: { type: 'quick' }, icon: 'bolt', needs: 'announcements' },
  { id: 'qa-lost-found', title: 'Lost or found message', keywords: 'lost found money wallet phone keys glasses hat aveida hashavas aveidah missing', action: { type: 'lost-found' }, icon: 'search', needs: 'announcements' },
  { id: 'qa-banner', title: 'New banner', keywords: 'ticker strip bottom', action: { type: 'new', kind: 'banner' }, icon: 'banner', needs: 'announcements' },
  { id: 'qa-takeover', title: 'New full-screen message', keywords: 'takeover full screen urgent emergency', action: { type: 'new', kind: 'takeover' }, icon: 'takeover', needs: 'announcements' },
  { id: 'qa-change-tomorrow', title: 'Change tomorrow\'s schedule', keywords: 'one day override cancel move time add one-off special schedule tomorrow', action: { type: 'change-day', when: 'tomorrow' }, icon: 'calendar', needs: 'schedule' },
  { id: 'qa-change-today', title: 'Change today\'s schedule', keywords: 'one day override cancel move time add one-off special schedule today', action: { type: 'change-day', when: 'today' }, icon: 'calendar', needs: 'schedule' },
  { id: 'qa-history', title: 'Recent changes (Undo)', keywords: 'history undo who changed what revert mistake', action: { type: 'go', section: 'history' }, icon: 'history', needs: 'history' },
  { id: 'qa-health', title: 'System health check', keywords: 'status working online offline disk zmanim fresh fix problems', action: { type: 'go', section: 'health' }, icon: 'pulse', needs: 'health' },
  { id: 'qa-update', title: 'Update the screen software', keywords: 'upgrade new version latest pi run update.sh roll back rollback', action: { type: 'go', section: 'health', match: 'Software update' }, icon: 'refresh', needs: 'team', box: true },
  { id: 'qa-pause', title: 'Pause the screen', keywords: 'stop rotation hold freeze', action: { type: 'command', name: 'pause' }, icon: 'pause', needs: 'slides' },
  { id: 'qa-resume', title: 'Resume the screen', keywords: 'play continue unpause', action: { type: 'command', name: 'resume' }, icon: 'play', needs: 'slides' },
  { id: 'qa-blank', title: 'Blank the screen', keywords: 'black off hide', action: { type: 'command', name: 'blank' }, icon: 'close', needs: 'slides' },
  { id: 'qa-next', title: 'Next slide on the screen', keywords: 'advance skip', action: { type: 'command', name: 'advance' }, icon: 'chevron', needs: 'slides' },
  { id: 'qa-preview', title: 'Open live preview in a new tab', keywords: 'view see tv screen', action: { type: 'preview' }, icon: 'external', needs: 'home' },
  { id: 'qa-invite', title: 'Invite someone', keywords: 'add person editor admin team', action: { type: 'go', section: 'team', match: 'Invite' }, icon: 'users', needs: 'team' },
  // AI connections: the owner must be able to lock them from search in one step (2026-11-29). Admin only ('team' = admin pages).
  { id: 'qa-ai-lock', title: 'Lock AI: turn every AI connection off now', keywords: 'ai lock mcp claude muse meta chatgpt connector assistant off disable stop block turn off emergency', action: { type: 'ai-lock', on: false }, icon: 'lock', needs: 'team', when: (s) => s?.settings?.aiAccess?.enabled === true },
  { id: 'qa-ai-unlock', title: 'Unlock AI: turn AI connections back on', keywords: 'ai unlock mcp claude muse meta chatgpt connector assistant on enable allow turn on', action: { type: 'ai-lock', on: true }, icon: 'lock', needs: 'team', when: (s) => s?.settings?.aiAccess?.enabled !== true },
  { id: 'qa-ai-cutoff', title: 'Cut off every AI connection (everyone signs in again)', keywords: 'ai mcp claude muse revoke cut off all disconnect keys sign out lock', action: { type: 'ai-revoke-all' }, icon: 'close', needs: 'team' },
  { id: 'qa-help', title: 'Open Help', keywords: 'how to guide tour', action: { type: 'go', section: 'help' }, icon: 'help', needs: 'help' },
]);

// ---------------------------------------------------------------- matching
function lev1(a, b) {
  // true if the edit distance between a and b is <= 1
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

export function tokenize(q) {
  return String(q || '').toLowerCase().split(/[\s,;/]+/).map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
}

function tokenScore(token, words) {
  let best = 0;
  for (const w of words) {
    if (w.startsWith(token)) best = Math.max(best, 3);
    else if (w.includes(token)) best = Math.max(best, 2);
    else if (token.length >= 5 && lev1(token, w.slice(0, token.length))) best = Math.max(best, 1);
  }
  return best;
}

/** Score a record against the query tokens; 0 = no match (every token must hit something). */
export function score(tokens, { title = '', keywords = '', crumb = '' }) {
  if (!tokens.length) return 0;
  const tw = tokenize(title); const kw = tokenize(keywords); const cw = tokenize(crumb);
  let total = 0;
  for (const t of tokens) {
    const a = tokenScore(t, tw); const b = tokenScore(t, kw); const c = tokenScore(t, cw);
    const s = Math.max(a ? a + 2 : 0, b ? b + 1 : 0, c);
    if (!s) return 0;
    total += s;
  }
  return total;
}

/** Split text into [{text, hit}] so the UI can mark what matched. */
export function highlight(text, tokens) {
  const src = String(text || '');
  if (!tokens.length) return [{ text: src, hit: false }];
  const lower = src.toLowerCase();
  const marks = new Array(src.length).fill(false);
  for (const t of tokens) {
    let from = 0;
    for (;;) {
      const i = lower.indexOf(t, from);
      if (i < 0) break;
      for (let k = i; k < i + t.length; k++) marks[k] = true;
      from = i + t.length;
    }
  }
  const out = [];
  for (let i = 0; i < src.length; i++) {
    const last = out[out.length - 1];
    if (last && last.hit === marks[i]) last.text += src[i]; else out.push({ text: src[i], hit: marks[i] });
  }
  return out;
}

function crumbOf(section) {
  const sec = sectionInfo(section);
  const area = areaInfo(areaOfSection(section));
  return [area && area.key !== 'home' ? area.en : null, sec?.en].filter(Boolean).join(' › ');
}

export const GROUPS = [
  { key: 'actions', title: 'Quick actions' },
  { key: 'settings', title: 'Settings & features' },
  { key: 'content', title: 'On the screen' },
  { key: 'help', title: 'Help' },
];

/**
 * Run a search. `state` is the admin state; `role` filters out anything the person cannot open.
 * Returns [{ key, title, items: [{ id, title, sub, icon, tokens, action, inline? }] }] (empty groups dropped).
 */
export function search(query, { state = {}, role } = {}) {
  const tokens = tokenize(query);
  const can = (section) => canOpenSection(role, section);
  const tz = state?.settings?.location?.timezone;
  const out = { actions: [], settings: [], content: [], help: [] };
  const push = (g, rec, s) => out[g].push({ ...rec, tokens, _s: s });

  for (const q of QUICK_ACTIONS) {
    if (!can(q.needs)) continue;
    if (q.when && !q.when(state)) continue;
    const s = tokens.length ? score(tokens, q) : 1;
    if (s) push('actions', { id: q.id, title: q.title, sub: 'Action', icon: q.icon, action: q.action }, s);
  }
  if (!tokens.length) {
    return GROUPS.map((g) => ({ ...g, items: out[g.key].slice(0, 6) })).filter((g) => g.items.length);
  }

  for (const [i, e] of SETTINGS_INDEX.entries()) {
    if (!can(e.needs || e.section)) continue;
    const crumb = crumbOf(e.section);
    const s = score(tokens, { title: e.title, keywords: e.keywords, crumb });
    if (s) push('settings', { id: `set-${i}`, title: e.title, sub: crumb, icon: 'gear', action: e.slide ? { type: 'slide-popup', section: e.section, slide: e.slide } : { type: 'go', section: e.section, tab: e.tab, anchor: e.anchor, match: e.match } }, s);
  }

  if (can('announcements')) {
    for (const a of state.announcements || []) {
      const title = announcementTitle(a);
      const st = announcementStatus(a, new Date(), { tz });
      // Every post, ended ones too (nothing a person posted can be lost), found by ANY of its text; it opens the post's popup.
      const s = score(tokens, { title, keywords: `${postSearchText(a)} ${a.display || 'slide'} post message` });
      if (s) {
        const paused = st === 'paused';
        push('content', {
          id: `ann-${a.id}`, title, sub: `Post · ${KIND_LABEL[kindOf(a)]} · ${postStatus(a, new Date(), { tz }).label}`, icon: 'megaphone',
          action: { type: 'manage-post', id: a.id },
          inline: st === 'live' || st === 'paused' || st === 'scheduled' ? { label: paused ? 'Resume' : 'Pause', action: { type: 'toggle-announcement', item: a, enabled: paused } } : null,
        }, s + 1);
      }
    }
  }
  if (can('slides')) {
    for (const sl of state.slides || []) {
      const title = slideLabel(sl);
      const s = score(tokens, { title, keywords: `slide ${sl.type || ''}` });
      if (s) push('content', { id: `slide-${sl.id}`, title, sub: `Slide · ${sl.enabled ? 'on' : 'off'}`, icon: 'screen', action: { type: 'go', section: 'slides', match: title } }, s);
    }
  }
  if (can('schedule')) {
    for (const e of state.scheduleEntries || []) {
      const s = score(tokens, { title: `${e.name || ''} ${e.nameHe || ''}`, keywords: `schedule ${e.category || ''}` });
      if (s) push('content', { id: `sch-${e.id}`, title: e.name || e.nameHe || 'Schedule item', sub: `Schedule · ${formatTime12(e.time)}`, icon: 'clock', action: { type: 'go', section: 'schedule', match: e.name } }, s);
    }
  }
  if (can('custom-days')) {
    for (const d of state.customDays || []) {
      const s = score(tokens, { title: d.title || '', keywords: 'custom day special date' });
      if (s) push('content', { id: `day-${d.id}`, title: d.title || 'Custom day', sub: 'Custom day', icon: 'calendar', action: { type: 'go', section: 'custom-days', match: d.title } }, s);
    }
  }
  if (can('help')) {
    for (const t of TOPICS) {
      const s = score(tokens, { title: t.title, keywords: (t.body || []).join(' ') });
      if (s) push('help', { id: `help-${t.id}`, title: t.title, sub: 'Help', icon: 'help', action: { type: 'go', section: 'help', match: t.title } }, s);
    }
    for (const g of GLOSSARY) {
      const s = score(tokens, { title: g.term, keywords: g.text });
      if (s) push('help', { id: `gloss-${g.term}`, title: g.term, sub: 'Help · what it means', icon: 'help', action: { type: 'go', section: 'help', match: g.term } }, s);
    }
  }

  return GROUPS.map((g) => ({
    ...g,
    items: out[g.key].sort((a, b) => b._s - a._s).slice(0, g.key === 'settings' ? 8 : 6),
  })).filter((g) => g.items.length);
}
