<!--
  The Studied.u feather (own drawing, traced from the Home mockup: 190 x 168 canvas px there).
  Vane with slits cut out through a mask, separate quill, horizontal mint-to-teal gradient.
  `width` scales it; the height follows the 190:168 aspect ratio.
-->
<script module lang="ts">
  let instances = 0;
</script>

<script lang="ts">
  let { width = 190 }: { width?: number } = $props();

  // Unique ids: several feathers may be on screen (gradient/mask ids are document-global).
  const uid = `su-feather-${++instances}`;
</script>

<svg
  class="feather"
  viewBox="-0.5 -0.5 190 168"
  width={width}
  height={(width * 168) / 190}
  aria-hidden="true"
>
  <defs>
    <linearGradient id="{uid}-g" x1="0" y1="0" x2="190" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#9dffad" />
      <stop offset="1" stop-color="#04b294" />
    </linearGradient>
    <mask id="{uid}-m" maskUnits="userSpaceOnUse" x="-10" y="-10" width="210" height="190">
      <rect x="-10" y="-10" width="210" height="190" fill="#fff" />
      <g fill="none" stroke="#000" stroke-linecap="round">
        <path d="M129 36 Q66 77 25 140" stroke-width="5.7" />
        <path d="M112 2 Q104 14 100.5 28" stroke-width="6" />
        <path d="M79 21 Q72 32 72 54.5" stroke-width="6" />
        <path d="M48.5 57 L48 69" stroke-width="3.5" />
        <path d="M130 59.5 Q146 63 166 58" stroke-width="5" />
      </g>
    </mask>
  </defs>
  <path
    mask="url(#{uid}-m)"
    fill="url(#{uid}-g)"
    d="M116 6 C122 2 128 1.5 140 1.5 C160 1.5 176 4 184 8.5 C189 11 189 17 186 22 C182 31 175 43 163 55
       C161 57 159 57.5 157 58 L157 63 C154 69 149 75 141 78.5 C135 81 126 83 117 84.5 C124 85.5 131 86.5 133 89
       C134 93 128 99 118 106 C108 114 100 120 94 124.5 C88 127 79 128 69 128.5 C74 130 76 132.5 76 134.5
       C75 138 69 140 62 141 C52 142 40 141.5 33 138 C27 134 23 128 22 120 L22 96 C23 86 27 78 33 71
       C36 67 39 64 42 61 L51 58.5 C52 52 52.5 47 56 42 C60 36 66 30 73.5 25.5 L83 24.5 C85 19 87 16 92 13.5
       C96 11.5 100 9.5 105 8 Z"
  />
  <path d="M26 127 L4.5 163.8" fill="none" stroke="url(#{uid}-g)" stroke-width="6.2" stroke-linecap="round" />
</svg>

<style>
  .feather {
    display: block;
    overflow: visible;
  }
</style>
