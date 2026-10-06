// The entry of the owner's tools worker (see tools.js). The runtime takes every export of an entry module for a
// handler and refuses to start on anything else, so this file exports the worker and nothing more.
import {worker} from './tools.js';
export default worker;
