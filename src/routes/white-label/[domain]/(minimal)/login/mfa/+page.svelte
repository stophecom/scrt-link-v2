<script lang="ts">
	import MfaChallengeForm from '#lib/components/forms/mfa-challenge-form.svelte';
	import SingleFormPage from '#lib/components/page/single-form-page.svelte';
	import { m } from '#lib/paraglide/messages.js';
</script>

<SingleFormPage title={m.mfa_challenge_title()} description={m.mfa_challenge_description()}>
	<MfaChallengeForm />
</SingleFormPage>
