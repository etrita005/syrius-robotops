import { ArrowLeft } from "@carbon/icons-react";
import { Button } from "@carbon/react";

interface Props {
  onBack: () => void;
  testId: "robot-mapping-back" | "robot-visualization-back";
}

export function BackToRobotsButton({ onBack, testId }: Props) {
  return (
    <Button type="button" kind="ghost" size="sm" renderIcon={ArrowLeft} data-testid={testId} onClick={onBack}>
      Back to Robots
    </Button>
  );
}
