export default {
  build: {
    rollupOptions: {
      input: [
        'index.html',
        'hangar.html',
        'hangar-mixamo.html',
        'animation-lab.html',
        ...[1, 2, 3, 4].map((i) => 'hangar-lab-' + i + '.html'),
      ],
    },
  },
}
