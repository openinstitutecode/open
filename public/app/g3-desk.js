// MEASUR Proctoring frontend, Batch G3: one entry for the desk depth pages. g1-desk.js loads first so every G3 route that
// says { replaces: true } finds the G1 page it replaces already registered, whatever order the browser fetched the files in.
import './g1-desk.js';
import './g3-board.js';
import './g3-roster.js';
import './g3-session-extras.js';
import './g3-session.js';
import './g3-alerts.js';
import './g3-queues.js';
import './g3-supervisor.js';
import './g3-examday.js';
import './g3-home.js';
