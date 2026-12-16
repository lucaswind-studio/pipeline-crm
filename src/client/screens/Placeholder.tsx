import { PageHeader } from '../components/ui.tsx';

export function Placeholder({ title, phase }: { title: string; phase?: number }) {
  return (
    <>
      <PageHeader title={title} />
      <p className="text-gray-500 dark:text-gray-400">
        {phase ? `This screen is built in phase ${phase}.` : 'There is nothing at this address.'}
      </p>
    </>
  );
}
