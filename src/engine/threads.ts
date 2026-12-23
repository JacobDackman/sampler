/** Thread sets: four shades from light to dark, then the melody thread. */
export interface Thread {
  /** Number on the skein (DMC stranded cotton). */
  code: string
  name: string
  rgb: [number, number, number]
}
export interface ThreadSet {
  id: string
  name: string
  threads: [Thread, Thread, Thread, Thread, Thread]
}

const t = (code: string, name: string, hex: string): Thread => ({
  code,
  name,
  rgb: [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number],
})

export const THREAD_SETS: ThreadSet[] = [
  {
    id: 'harbour',
    name: 'Harbor',
    threads: [
      t('3325', 'Baby Blue Light', 'B8D2E6'),
      t('334', 'Baby Blue Medium', '739FC1'),
      t('312', 'Baby Blue Very Dark', '35668B'),
      t('939', 'Navy Blue Very Dark', '1B2853'),
      t('783', 'Topaz Medium', 'CE9124'),
    ],
  },
  {
    id: 'hearth',
    name: 'Hearth',
    threads: [
      t('3854', 'Autumn Gold Medium', 'F2AF68'),
      t('3776', 'Mahogany Light', 'CF7939'),
      t('400', 'Mahogany Dark', '8F430F'),
      t('938', 'Coffee Brown Ultra Dark', '361F0E'),
      t('3847', 'Teal Green Dark', '347D75'),
    ],
  },
  {
    id: 'hedgerow',
    name: 'Hedgerow',
    threads: [
      t('3348', 'Yellow Green Light', 'CCD9B1'),
      t('470', 'Avocado Green Light', '94AB4F'),
      t('937', 'Avocado Green Medium', '627133'),
      t('934', 'Avocado Green Black', '313919'),
      t('321', 'Red', 'C72B3B'),
    ],
  },
  {
    id: 'garnet',
    name: 'Garnet',
    threads: [
      t('760', 'Salmon', 'F5ADAD'),
      t('3328', 'Salmon Dark', 'E36D6D'),
      t('498', 'Red Dark', 'A7132B'),
      t('154', 'Grape Very Dark', '572433'),
      t('783', 'Topaz Medium', 'CE9124'),
    ],
  },
  {
    // Keeps its five looks apart on a printer that has only black.
    id: 'blackwork',
    name: 'Blackwork',
    threads: [
      t('318', 'Steel Gray Light', 'ABABAB'),
      t('317', 'Pewter Gray', '6C6C6C'),
      t('3799', 'Pewter Gray Very Dark', '424242'),
      t('310', 'Black', '000000'),
      t('321', 'Red', 'C72B3B'),
    ],
  },
]

export const threadSet = (id: string): ThreadSet => THREAD_SETS.find((s) => s.id === id) ?? THREAD_SETS[0]
