import { getBlogPosts } from '#lib/server/blog.ts';

export async function load() {
	const posts = await getBlogPosts();

	return { posts };
}
