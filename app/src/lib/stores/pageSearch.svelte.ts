// The one search box (30 Nov 2026, Lou: "one search box"): what is typed in the top bar filters the
// task lists of the page in view, as you type (TaskList, Upcoming, Planner), and the box lists
// what matches everywhere (projects, labels, filters, tasks): Enter or a click opens it. Cleared
// when another page opens. Project names are kept here so every list can match them.
export const pageSearch = $state({ q: '', projects: new Map<number, string>() });

export function clearPageSearch() {
	pageSearch.q = '';
}
