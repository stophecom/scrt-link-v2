// Tests for cn(): the clsx + tailwind-merge helper every shadcn-svelte component
// uses to let a caller's `class` override a variant's classes. Runs in Node.
import { describe, expect, it } from 'vitest';

import { buttonVariants } from '#lib/components/ui/button/index.js';

import { cn } from './utils';

// Order-insensitive comparison: tailwind-merge keeps the surviving classes in
// input order, which isn't what these tests are about.
const classes = (value: string) => value.split(/\s+/).filter(Boolean).sort();

describe('cn', () => {
	it('joins conditional class values like clsx', () => {
		expect(cn('a', false, undefined, null, { b: true, c: false }, ['d'])).toBe('a b d');
	});

	it('lets a later class win a conflict', () => {
		expect(cn('px-2 py-1', 'px-4')).toBe('py-1 px-4');
		expect(cn('bg-primary', 'bg-destructive')).toBe('bg-destructive');
		expect(cn('hover:bg-current/10', 'hover:bg-secondary')).toBe('hover:bg-secondary');
	});

	it('resolves Tailwind v4 class names', () => {
		expect(cn('shadow-xs', 'shadow-sm')).toBe('shadow-sm');
		expect(cn('rounded-xs', 'rounded-sm')).toBe('rounded-sm');
		expect(cn('outline-hidden', 'outline-none')).toBe('outline-none');
		expect(cn('bg-linear-to-bl', 'bg-linear-to-r')).toBe('bg-linear-to-r');
	});

	it('keeps important classes apart from normal ones', () => {
		// Both forms are kept: CSS !important decides, not class order.
		expect(cn('px-0!', 'px-4')).toBe('px-0! px-4');
		expect(cn('px-0!', 'px-4!')).toBe('px-4!');
	});
});

describe('cn with buttonVariants', () => {
	const button = (props: Parameters<typeof buttonVariants>[0], className?: string) =>
		cn(buttonVariants(props), className);

	it('applies the default variant and size', () => {
		const result = classes(button({}));
		expect(result).toEqual(expect.arrayContaining(['bg-primary', 'h-12', 'px-4', 'py-2']));
	});

	it('lets a custom class override the variant', () => {
		const result = classes(button({ variant: 'default' }, 'bg-secondary rounded-full'));
		expect(result).toContain('bg-secondary');
		expect(result).not.toContain('bg-primary');
		expect(result).toContain('rounded-full');
		expect(result).not.toContain('rounded-md');
		// Hover state is its own group and survives.
		expect(result).toContain('hover:bg-primary/90');
	});

	it('lets a custom class override the size', () => {
		const result = classes(button({ size: 'sm' }, 'h-20 px-8'));
		expect(result).toEqual(expect.arrayContaining(['h-20', 'px-8']));
		expect(result).not.toContain('h-9');
		expect(result).not.toContain('px-3');
	});

	it('picks one size per size variant', () => {
		expect(classes(button({ size: 'lg' }))).toEqual(
			expect.arrayContaining(['h-14', 'px-6', 'rounded-md'])
		);
		const icon = classes(button({ size: 'icon' }));
		expect(icon).toEqual(expect.arrayContaining(['h-12', 'w-12']));
		// The default size's padding comes only from the default size.
		expect(icon).not.toContain('px-4');
	});

	it('zeroes the link variant padding and height whatever the size', () => {
		for (const size of ['default', 'sm', 'lg'] as const) {
			const result = classes(button({ variant: 'link', size }));
			// The important classes survive the merge next to the size's own
			// h-*/px-*, and win in CSS.
			expect(result).toEqual(expect.arrayContaining(['px-0!', 'h-auto!']));
			expect(result).not.toContain('bg-primary');
		}
	});

	it('keeps the link variant padding when a caller adds normal padding', () => {
		const result = classes(button({ variant: 'link' }, 'px-2'));
		expect(result).toEqual(expect.arrayContaining(['px-0!', 'px-2']));
	});
});
