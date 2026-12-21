import "./MatchResult.css";

const MatchResult = ({ result }) => {
  if (!result) return null;

  // Determine color class based on score
  const getScoreClass = (score) => {
    if (score >= 80) return "high";
    if (score >= 50) return "mid";
    return "low";
  };

  return (
    <div className="result-card">
      {/* 1. Score Section */}
      <div className="score-header">
        <div className={`score-ring ${getScoreClass(result.matchScore)}`}>
          <span className="score-number">{result.matchScore}%</span>
        </div>
        <span className="score-label">Match Score</span>
      </div>

      {/* 2. Skills Grid */}
      <div className="skills-container">
        {/* Matched Skills */}
        <div className="skill-column">
          <h3>
             Matched Skills
          </h3>
          <div className="tags-wrapper">
            {result.matchedSkills?.length > 0 ? (
              result.matchedSkills.map((skill, index) => (
                <span key={index} className="skill-tag match">
                  {skill}
                </span>
              ))
            ) : (
              <span className="text-muted">No specific matches found.</span>
            )}
          </div>
        </div>

        {/* Missing Skills */}
        <div className="skill-column">
          <h3>
             Missing Skills
          </h3>
          <div className="tags-wrapper">
            {result.missingSkills?.length > 0 ? (
              result.missingSkills.map((skill, index) => (
                <span key={index} className="skill-tag missing">
                  {skill}
                </span>
              ))
            ) : (
              <span className="text-muted">
                Great match! No missing skills.
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="divider-line"></div>

      {/* 3. Deep Analysis Section */}
      <div className="analysis-grid">
        {/* Strengths */}
        {result.strengths?.length > 0 && (
          <div className="analysis-box strength-box">
            <h4> Key Strengths</h4>
            <ul>
              {result.strengths.map((str, i) => (
                <li key={i}>{str}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Improvements */}
        {result.improvements?.length > 0 && (
          <div className="analysis-box improvement-box">
            <h4>Areas for Improvement</h4>
            <ul>
              {result.improvements.map((imp, i) => (
                <li key={i}>{imp}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* 4. Final Verdict */}
      {result.finalVerdict && (
        <div className="verdict-box">
          <h4>Verdict</h4>
          <p>{result.finalVerdict}</p>
        </div>
      )}
    </div>
  );
};

export default MatchResult;
