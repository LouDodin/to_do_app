// A box changed in place (a name in Shopping, a cell in the Library, 2 Dec 2026): Enter keeps the
// change, Esc puts back what was there, as in every other place a name is edited.
export function inlineField(node: HTMLInputElement) {
	let before = node.value;
	const focus = () => (before = node.value);
	const key = (e: KeyboardEvent) => {
		if (e.key === 'Enter') {
			e.preventDefault();
			node.blur();
		} else if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			node.value = before;
			node.blur();
		}
	};
	node.addEventListener('focus', focus);
	node.addEventListener('keydown', key);
	return {
		destroy() {
			node.removeEventListener('focus', focus);
			node.removeEventListener('keydown', key);
		}
	};
}
