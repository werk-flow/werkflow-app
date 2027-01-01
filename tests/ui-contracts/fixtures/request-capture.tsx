import { readRequestCaptureContract, RequestCaptureContractFixture } from '../request-capture-boundaries';
import { answerEveryRead } from '../background-read-boundaries';
import { mountFixture } from '../mount-fixture';

answerEveryRead(readRequestCaptureContract);
mountFixture(<RequestCaptureContractFixture />);
