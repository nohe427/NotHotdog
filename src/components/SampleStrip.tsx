import type { SampleId } from '../services/demoClassifier';

type PresetSampleId = Exclude<SampleId, 'custom'>;

interface SampleItem {
  id: PresetSampleId;
  label: string;
  src: string;
  alt: string;
}

const BASE_URL = import.meta.env.BASE_URL;

const SAMPLES: SampleItem[] = [
  {
    id: 'hotdog',
    label: 'Hotdog',
    src: `${BASE_URL}samples/hotdog.png`,
    alt: 'Classic hot dog sample',
  },
  {
    id: 'pizza',
    label: 'Pizza',
    src: `${BASE_URL}samples/pizza.png`,
    alt: 'Pepperoni pizza slice sample',
  },
  {
    id: 'dachshund',
    label: 'Dachshund',
    src: `${BASE_URL}samples/dachshund.png`,
    alt: 'Dachshund dog sample',
  },
];

interface SampleStripProps {
  disabled?: boolean;
  onSelectSample: (sampleId: PresetSampleId, imageUrl: string) => void;
}

export function SampleStrip({ disabled = false, onSelectSample }: SampleStripProps) {
  return (
    <div className="sample-strip" aria-label="Sample photos">
      <span className="sample-label">Try a sample</span>
      <div className="sample-chips">
        {SAMPLES.map((sample) => (
          <button
            key={sample.id}
            id={`sample-btn-${sample.id}`}
            type="button"
            className="sample-chip"
            disabled={disabled}
            onClick={() => onSelectSample(sample.id, sample.src)}
          >
            <img className="sample-thumb" src={sample.src} alt={sample.alt} />
            <span>{sample.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
