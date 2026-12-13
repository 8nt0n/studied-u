<!--
  One of the two podcast hosts: an original flat cartoon bust drawn in SVG, so it scales with the canvas and needs no
  image files. While `talking`, the figure wobbles from the shoulders and the mouth flaps; the listener stays still.
-->
<script lang="ts">
  let { who, talking = false, dimmed = false }: { who: 0 | 1; talking?: boolean; dimmed?: boolean } = $props();
</script>

<div class="pod-host" class:pod-talking={talking} class:pod-dimmed={dimmed}>
  <svg viewBox="0 0 200 240" aria-hidden="true">
    {#if who === 0}
      <path class="pod-sway" d="M152 66c26 6 40 34 34 62-4 18-16 30-30 34 8-14 10-30 4-46-4-12-14-20-22-24z" fill="#d9601f" />
      <path d="M14 240c2-44 40-74 86-74s84 30 86 74z" fill="#19a79c" />
      <path d="M62 174c10 16 24 24 38 24s28-8 38-24l-12-10H74z" fill="#128077" />
      <rect x="82" y="136" width="36" height="46" rx="16" fill="#e7b088" />
      <circle cx="100" cy="88" r="68" fill="#ee7a33" />
      <ellipse cx="100" cy="98" rx="56" ry="60" fill="#f7cda8" />
      <path d="M42 96C40 50 72 28 104 28c34 0 56 26 54 64-20-6-36-18-46-34-10 20-34 34-70 38z" fill="#ee7a33" />
      <circle cx="66" cy="120" r="11" fill="#f09a8e" opacity=".55" />
      <circle cx="134" cy="120" r="11" fill="#f09a8e" opacity=".55" />
      <g class="pod-eyes" fill="#2b2230">
        <circle cx="78" cy="104" r="7.5" />
        <circle cx="122" cy="104" r="7.5" />
      </g>
      <circle cx="80.5" cy="101" r="2.4" fill="#fff" />
      <circle cx="124.5" cy="101" r="2.4" fill="#fff" />
      <path d="M67 88q10-7 21-3M112 85q11-4 21 3" fill="none" stroke="#b9531c" stroke-width="4.5" stroke-linecap="round" />
    {:else}
      <path d="M14 240c2-46 40-76 86-76s84 30 86 76z" fill="#6c5ce7" />
      <path d="M72 168l28 26 28-26-10-8H82z" fill="#f4f1ff" />
      <path d="M88 186l12 10 12-10-4 54H92z" fill="#ffc53d" />
      <rect x="82" y="134" width="36" height="46" rx="16" fill="#9a6240" />
      <circle cx="42" cy="104" r="12" fill="#b4764e" />
      <circle cx="158" cy="104" r="12" fill="#b4764e" />
      <ellipse cx="100" cy="98" rx="56" ry="60" fill="#c58a60" />
      <path d="M42 90c-8-38 18-68 56-70 18-8 40-4 50 8 14 8 18 34 10 62-6-16-14-26-26-32-24 10-54 8-72 2-10 8-16 18-18 30z" fill="#2c2438" />
      <circle cx="68" cy="120" r="10" fill="#a8604a" opacity=".45" />
      <circle cx="132" cy="120" r="10" fill="#a8604a" opacity=".45" />
      <g class="pod-eyes" fill="#1c1626">
        <circle cx="78" cy="102" r="7" />
        <circle cx="122" cy="102" r="7" />
      </g>
      <circle cx="80.5" cy="99" r="2.2" fill="#fff" />
      <circle cx="124.5" cy="99" r="2.2" fill="#fff" />
      <g fill="none" stroke="#f4f1ff" stroke-width="4.5">
        <circle cx="78" cy="102" r="19" />
        <circle cx="122" cy="102" r="19" />
        <path d="M97 100q3-3 6 0" />
      </g>
    {/if}
    <path d="M97 116q3 5 7 2" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="3.5" stroke-linecap="round" />
    <g class="pod-mouth-shut">
      <path d="M84 134q16 13 32 0" fill="none" stroke="#6d2b35" stroke-width="5" stroke-linecap="round" />
    </g>
    <g class="pod-mouth-open">
      <path d="M82 130q18-5 36 0 0 22-18 22t-18-22z" fill="#6d2b35" />
      <path d="M90 145q10-7 20 0-4 7-10 7t-10-7z" fill="#f0737c" />
      <path d="M85 131q15-3 30 0l-1 5q-14-3-28 0z" fill="#fff" />
    </g>
  </svg>
</div>

<style>
  .pod-host {
    width: 186px;
    flex: none;
    transform-origin: 50% 100%;
    transition:
      opacity 0.2s ease,
      filter 0.2s ease;
  }

  .pod-host svg {
    display: block;
    width: 100%;
    height: auto;
  }

  .pod-dimmed {
    opacity: 0.72;
    filter: saturate(0.8);
  }

  .pod-talking {
    animation: pod-wobble 0.62s ease-in-out infinite alternate;
  }

  .pod-eyes {
    transform-box: fill-box;
    transform-origin: center;
    animation: pod-blink 4.3s linear infinite;
  }

  .pod-sway {
    transform-origin: 150px 70px;
  }

  .pod-talking .pod-sway {
    animation: pod-swing 0.62s ease-in-out infinite alternate;
  }

  .pod-mouth-open {
    opacity: 0;
  }

  .pod-talking .pod-mouth-open {
    animation: pod-flap 0.34s steps(1) infinite;
  }

  .pod-talking .pod-mouth-shut {
    animation: pod-flap 0.34s steps(1) infinite reverse;
  }

  @keyframes pod-wobble {
    from {
      transform: rotate(-3.2deg) translateY(0);
    }
    to {
      transform: rotate(3.2deg) translateY(-5px);
    }
  }

  @keyframes pod-swing {
    from {
      transform: rotate(-5deg);
    }
    to {
      transform: rotate(7deg);
    }
  }

  @keyframes pod-flap {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0;
    }
  }

  @keyframes pod-blink {
    0%,
    95%,
    100% {
      transform: scaleY(1);
    }
    97.5% {
      transform: scaleY(0.1);
    }
  }
</style>
