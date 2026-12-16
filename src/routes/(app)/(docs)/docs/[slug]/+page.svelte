<script lang="ts">
	import GuidePage from '../guide-page.svelte';

	let { data } = $props();
</script>

<GuidePage guide={data.guide} />
